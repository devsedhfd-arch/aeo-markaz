// Bulk school list: rows copied from Excel (tab separated) or a CSV, with a header row.
// Used when a DMO/AEO has a school list but no census file per school yet.

export interface ListedSchool { emis: string; name: string; tehsil: string; markaz: string; gender: string; project: string; dmo: string }
export interface ParsedList { schools: ListedSchool[]; warnings: string[] }

const clean = (s: string | undefined) => (s ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

function splitLine(line: string, delim: string): string[] {
  if (delim === '\t') return line.split('\t').map(clean);
  const out: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { out.push(clean(cur)); cur = ''; }
    else cur += c;
  }
  out.push(clean(cur));
  return out;
}

export function parseSchoolList(text: string): ParsedList {
  const warnings: string[] = [];
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim() !== '');
  if (lines.length < 2) return { schools: [], warnings: ['Paste the header row and at least one school.'] };
  const delim = lines[0].includes('\t') ? '\t' : ',';
  const head = splitLine(lines[0], delim).map((h) => h.toLowerCase());
  const find = (...keys: string[]) => head.findIndex((h) => keys.some((k) => h.includes(k)));
  const cEmis = find('emis'), cName = find('school name', 'school'), cTehsil = find('tehsil'), cMarkaz = find('markaz'), cProject = find('project'), cDmo = find('dmo');
  if (cEmis < 0 || cName < 0) return { schools: [], warnings: ['The header row needs an "EMIS" column and a "School Name" column.'] };
  const seen = new Set<string>();
  const schools: ListedSchool[] = [];
  lines.slice(1).forEach((line, i) => {
    const c = splitLine(line, delim);
    const emis = (c[cEmis] ?? '').replace(/\D/g, '');
    const name = clean(c[cName]);
    if (!/^\d{8}$/.test(emis)) { warnings.push(`Row ${i + 2}: EMIS "${c[cEmis] ?? ''}" is not 8 digits, skipped.`); return; }
    if (!name) { warnings.push(`Row ${i + 2}: no school name, skipped.`); return; }
    if (seen.has(emis)) { warnings.push(`Row ${i + 2}: ${emis} repeated, skipped.`); return; }
    seen.add(emis);
    const markaz = cMarkaz >= 0 ? clean(c[cMarkaz]) : '';
    const g = /-\s*(MALE|FEMALE)\s*$/i.exec(markaz)?.[1];
    schools.push({
      emis, name, markaz,
      tehsil: cTehsil >= 0 ? clean(c[cTehsil]) : '',
      gender: g ? g[0].toUpperCase() + g.slice(1).toLowerCase() : '',
      project: cProject >= 0 ? clean(c[cProject]) : '',
      dmo: cDmo >= 0 ? clean(c[cDmo]) : '',
    });
  });
  return { schools, warnings };
}

/** A Schools "profile" record with no census numbers yet; the screens treat the empty lists as zero. */
export function profileFor(s: ListedSchool) {
  return {
    basic: { emis: s.emis, name: s.name, tehsil: s.tehsil, markaz: s.markaz, gender: s.gender, project: s.project, dmo: s.dmo },
    enrolment: [], enrolmentTotal: null, teachingPosts: [], nonTeachingPosts: [], importedAt: Date.now(), source: 'list',
  };
}

/** CSV with a BOM so Excel shows Urdu and keeps the 8-digit EMIS as text-like. */
export function pinsCsv(rows: { emis: string; name: string; pin: string }[]): string {
  const q = (v: string) => '"' + v.replace(/"/g, '""') + '"';
  return '\ufeff' + ['EMIS,School,PIN', ...rows.map((r) => [r.emis, q(r.name), r.pin].join(','))].join('\r\n');
}
