// Census HTML importer. Runs in the browser; the file never leaves the phone/PC until the AEO confirms.
// Rules (from the field errors): read cells by position, key on the EMIS inside the file (never the file name),
// validate boys+girls=total, skip CNIC / DOB / disability / bank details, tolerate missing sections.

export interface ClassRow { cls: string; boys: number; girls: number; total: number }
export interface PostRow { post: string; sanctioned: number; filledMale: number; filledFemale: number }
export interface TeacherRow { persNo: string; name: string; gender: string; designation: string }
export interface CensusProfile {
  emis: string;
  basic: Record<string, string>;
  enrolment: ClassRow[];
  enrolmentTotal: { boys: number; girls: number; total: number } | null;
  teachingPosts: PostRow[];
  nonTeachingPosts: PostRow[];
  teachers: TeacherRow[];
  warnings: string[];
}

const BASIC_LABELS: Record<string, string> = {
  'EMIS Code': 'emis', 'School Name': 'name', 'School Contact #': 'phone', 'Address': 'address',
  'District': 'district', 'Tehsil': 'tehsil', 'Markaz': 'markaz', 'Moza': 'moza', 'Village / Mohalla': 'village',
  'UC Name / No.': 'uc', 'Head Mobile #': 'headMobile', 'Rural / Urban': 'ruralUrban', 'School Type': 'type',
  'School Status': 'status', 'Medium': 'medium', 'Shift': 'shift', 'School Gender': 'gender',
  'School Level': 'level', 'Establishment Year': 'established',
  'Total Class Rooms': 'classrooms', 'Functional Class Rooms': 'functionalClassrooms',
  'Dangerous classrooms declared by School Head': 'dangerousClassrooms',
  'Total classes with students': 'classesWithStudents', 'Total Class Sections': 'sections',
};
const CLASS_NAMES = ['ECE', 'Katchi', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

const clean = (s: string | null | undefined) => (s ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
const num = (s: string) => { const n = parseInt(clean(s).replace(/[^\d-]/g, ''), 10); return Number.isFinite(n) ? n : 0; };

function rowCells(tr: Element): string[] {
  return Array.from(tr.children).filter((c) => /^(TD|TH)$/i.test(c.tagName)).map((c) => clean(c.textContent));
}

export function parseCensus(html: string): CensusProfile {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const warnings: string[] = [];
  const basic: Record<string, string> = {};

  const stripUrdu = (x: string) => clean(x.replace(/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/g, ''));
  // Document order list of section headings and table rows. Hidden duplicate tables collapse on key below.
  type Item = { h: string } | { r: string[] };
  const items: Item[] = [];
  doc.querySelectorAll('h4, tr').forEach((el) => {
    if (el.tagName === 'H4') items.push({ h: stripUrdu(el.textContent ?? '') });
    else { const c = rowCells(el); if (c.length) items.push({ r: c }); }
  });
  const allRows = items.filter((i): i is { r: string[] } => 'r' in i).map((i) => i.r);

  // Basic info sits in label/value blocks, not table rows.
  doc.querySelectorAll('.fcol').forEach((box) => {
    const lbl = box.querySelector('.lbl'); const val = box.querySelector('.value');
    if (!lbl || !val) return;
    const field = BASIC_LABELS[stripUrdu(lbl.textContent ?? '')];
    if (field && basic[field] === undefined) basic[field] = clean(val.textContent);
  });
  const emis = basic.emis;
  if (!/^\d{8}$/.test(emis ?? '')) warnings.push('No valid 8-digit EMIS code found inside the file.');

  // Enrolment: rows starting with a class name followed by at least 3 numbers (boys, girls, total).
  const enrolment: ClassRow[] = [];
  let enrolmentTotal: CensusProfile['enrolmentTotal'] = null;
  const seen = new Set<string>();
  for (const r of allRows) {
    if (r.length < 4) continue;
    const isClass = CLASS_NAMES.includes(r[0]);
    const isTotal = r[0] === 'Total';
    if (!isClass && !isTotal) continue;
    if (!/^\d+$/.test(r[1]) || !/^\d+$/.test(r[2]) || !/^\d+$/.test(r[3])) continue;
    // Enrolment rows carry nine numbers (enrolment, repeaters, refugee); staff Total rows carry other layouts.
    if (isClass) {
      if (seen.has(r[0])) continue;
      seen.add(r[0]);
      const row = { cls: r[0], boys: num(r[1]), girls: num(r[2]), total: num(r[3]) };
      if (row.boys + row.girls !== row.total) warnings.push(`Class ${row.cls}: boys + girls does not equal total.`);
      enrolment.push(row);
    } else if (!enrolmentTotal && r.length === 10 && enrolment.length > 0) {
      enrolmentTotal = { boys: num(r[1]), girls: num(r[2]), total: num(r[3]) };
    }
  }
  if (enrolment.length === 0) warnings.push('Enrolment table not found.');
  else {
    const sum = enrolment.reduce((a, c) => a + c.total, 0);
    if (enrolmentTotal && enrolmentTotal.total !== sum) warnings.push(`Class totals add up to ${sum} but the file's total row says ${enrolmentTotal.total}.`);
  }

  // Posts tables and teacher list, driven by section headings in document order.
  const teachingPosts: PostRow[] = [], nonTeachingPosts: PostRow[] = [];
  const teachers: TeacherRow[] = [];
  const seenPost = new Set<string>(), seenTeacher = new Set<string>();
  let mode: 'none' | 'nonTeaching' | 'teaching' | 'teachers' = 'none';
  for (const it of items) {
    if ('h' in it) {
      const h = it.h;
      if (/^Information About Non-Teaching Staff/i.test(h)) mode = 'nonTeaching';
      else if (/^Information About Posts of Teaching Staff/i.test(h)) mode = 'teaching';
      else if (/^List of Teaching Staff/i.test(h)) mode = 'teachers';
      else if (/^(Information About STI|List of Non-Teaching)/i.test(h)) mode = 'none';
      continue;
    }
    const r = it.r;
    if ((mode === 'teaching' || mode === 'nonTeaching') && r.length >= 4 && /^\d+$/.test(r[1]) && /^\d+$/.test(r[2]) && /^\d+$/.test(r[3]) && r[0] !== 'Total') {
      const key = mode + r[0];
      if (seenPost.has(key)) continue;
      seenPost.add(key);
      const row = { post: stripUrdu(r[0]), sanctioned: num(r[1]), filledMale: num(r[2]), filledFemale: num(r[3]) };
      (mode === 'teaching' ? teachingPosts : nonTeachingPosts).push(row);
    } else if (mode === 'teachers' && r.length >= 8 && /^\d+$/.test(r[0])) {
      const g = r.findIndex((c, i) => i >= 3 && /^(Male|Female)$/i.test(c));
      if (g < 0 || seenTeacher.has(r[1])) continue;
      seenTeacher.add(r[1]);
      // Position based. Name cell holds English then Urdu; designation sits one cell after the DOB. CNIC and DOB are never kept.
      teachers.push({ persNo: r[1], name: stripUrdu(r[g - 1]), gender: r[g], designation: r[g + 2] ?? '' });
    }
  }
  if (teachingPosts.length === 0) warnings.push('Teaching posts table not found.');
  if (teachers.length === 0) warnings.push('Teacher list not found.');
  else {
    const filled = teachingPosts.reduce((a, p) => a + p.filledMale + p.filledFemale, 0);
    if (teachingPosts.length && filled !== teachers.length) warnings.push(`Teacher list has ${teachers.length} names but posts table shows ${filled} filled.`);
  }

  return { emis: emis ?? '', basic, enrolment, enrolmentTotal, teachingPosts, nonTeachingPosts, teachers, warnings };
}

export function summarise(p: CensusProfile) {
  const filled = p.teachingPosts.reduce((a, x) => a + x.filledMale + x.filledFemale, 0);
  const sanctioned = p.teachingPosts.reduce((a, x) => a + x.sanctioned, 0);
  return { students: p.enrolment.reduce((a, c) => a + c.total, 0), sanctioned, filled, teachers: p.teachers.length };
}

/** The file name can lie (a wrong file saved under another school's code). The EMIS inside the file wins; the AEO is told. */
export function filenameWarning(fileName: string, p: CensusProfile): string | null {
  const m = fileName.match(/(\d{8})(?!.*\d{8})/);
  if (m && p.emis && m[1] !== p.emis) return `File name says ${m[1]} but the form inside is for ${p.emis}. Importing under ${p.emis}.`;
  return null;
}

/** A file that is missing its teacher list or posts table must never replace a good profile. Returns the reason, or null if it can be imported. */
export function blockReason(p: CensusProfile): string | null {
  if (!/^\d{8}$/.test(p.emis)) return 'No valid school code inside the file.';
  const missing = p.warnings.filter((w) => /not found/i.test(w));
  return missing.length ? 'This file is incomplete (' + missing.join(' ').replace(/\s+/g, ' ') + ') Download the form again from the census portal.' : null;
}
