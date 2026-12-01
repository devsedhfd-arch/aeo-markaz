import { useLiveQuery } from './live';
import { db } from './db';

export const CLASS_NAMES = ['ECE', 'Katchi', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
export interface Student { id: string; name: string; father?: string; phone?: string }
export interface TestRec { exam: string; subject: string; total: number; date: string; by?: string }
/** One value per student: a number, or null when the student was absent. */
export interface MarksRec { rows: Record<string, number | null> }
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
/** A subject mark below this share of the total counts as a fail. Punjab boards use 33%. */
export const PASS_PCT = 33;

export function gradeOf(p: number): string {
  return p >= 80 ? 'A+' : p >= 70 ? 'A' : p >= 60 ? 'B' : p >= 50 ? 'C' : p >= 40 ? 'D' : 'E';
}

export interface SubjectResult { subject: string; total: number; got: number | null }
export interface StudentResult {
  sid: string; name: string; father?: string; phone?: string; roll: number;
  subjects: SubjectResult[]; got: number; max: number; pct: number; grade: string; rank: number; pass: boolean;
}

/**
 * Builds the result of one class for one exam. Each test of that exam is a subject. A student absent in a subject
 * scores nothing there and that subject is left out of their percentage. Position is by percentage; equal
 * percentages share a position.
 */
export function buildResults(students: Student[], tests: { id: string; t: TestRec }[], marks: Record<string, MarksRec | undefined>): StudentResult[] {
  const list: StudentResult[] = students.map((s, i) => {
    const subjects = tests.map(({ id, t }) => {
      const v = marks[id]?.rows?.[s.id];
      return { subject: t.subject, total: t.total, got: typeof v === 'number' ? v : null };
    });
    const sat = subjects.filter((x) => x.got !== null);
    const got = sat.reduce((a, x) => a + (x.got as number), 0), max = sat.reduce((a, x) => a + x.total, 0);
    const pct = max > 0 ? Math.round((got / max) * 1000) / 10 : 0;
    const pass = max > 0 && sat.every((x) => (x.got as number) / x.total * 100 >= PASS_PCT);
    return { sid: s.id, name: s.name, father: s.father, phone: s.phone, roll: i + 1, subjects, got, max, pct, grade: gradeOf(pct), rank: 0, pass };
  });
  const ranked = list.filter((r) => r.max > 0).sort((a, b) => b.pct - a.pct);
  ranked.forEach((r, i) => { r.rank = i > 0 && r.pct === ranked[i - 1].pct ? ranked[i - 1].rank : i + 1; });
  return list;
}

/** The school's data this phone holds for one class: students, tests (newest first) and marks. */
export function useClassData(emis: string, cls: string) {
  return useLiveQuery(async () => {
    const all = await db.records.toArray();
    const mine = all.filter((r) => !r.deleted && r.key.startsWith(`${emis}|`));
    const students = (mine.find((r) => r.table === 'Students' && r.key === `${emis}|${cls}`)?.data as { students?: Student[] } | undefined)?.students ?? [];
    const tests = mine.filter((r) => r.table === 'Tests' && r.key.startsWith(`${emis}|${cls}|`))
      .map((r) => ({ id: r.key.split('|')[2], t: r.data as TestRec, at: r.updatedAt })).sort((a, b) => b.t.date.localeCompare(a.t.date) || b.at - a.at);
    const marks: Record<string, MarksRec> = {};
    mine.filter((r) => r.table === 'Marks' && r.key.startsWith(`${emis}|${cls}|`)).forEach((r) => { marks[r.key.split('|')[2]] = r.data as MarksRec; });
    const school = (mine.find((r) => r.table === 'Schools')?.data as { basic?: { name?: string } } | undefined)?.basic?.name ?? '';
    return { students, tests, marks, school };
  }, { students: [] as Student[], tests: [] as { id: string; t: TestRec; at: number }[], marks: {} as Record<string, MarksRec>, school: '' });
}

/** Turns 0300-1234567, +92 300 1234567 or 923001234567 into 923001234567. Returns '' when it does not look like a phone number. */
export function waNumber(p?: string): string {
  let d = (p ?? '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0')) d = '92' + d.slice(1);
  return d.length >= 11 && d.length <= 15 ? d : '';
}

/** The result as a WhatsApp message. A link cannot carry a picture, so this is the text version of the card. */
export function resultText(r: StudentResult, o: { school: string; cls: string; exam: string }): string {
  const lines = [
    o.school, `${o.exam} - Class ${o.cls}`, '',
    `${r.name}${r.father ? ` (S/O ${r.father})` : ''}  Roll ${r.roll}`,
    ...r.subjects.map((s) => `${s.subject}: ${s.got === null ? 'Absent' : `${s.got}/${s.total}`}`),
    '', `Total: ${r.got}/${r.max}  (${r.pct}%)`, `Grade: ${r.grade}   Position: ${r.rank}`, r.pass ? 'Result: PASS' : 'Result: needs improvement',
  ];
  return lines.filter((l, i) => l !== '' || i > 0).join('\n');
}
export const waLink = (phone: string | undefined, text: string) => `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`;

const isRtl = (s: string) => /[؀-ۿ]/.test(s);

/** Draws one student's result card as a PNG. Works offline: it only uses canvas and the phone's own fonts. */
export async function drawCard(r: StudentResult, o: { school: string; cls: string; exam: string; date: string }): Promise<Blob> {
  const W = 900, rowH = 64, top = 330, H = top + 64 + r.subjects.length * rowH + 250;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d')!;
  const font = (px: number, bold = false) => `${bold ? '700 ' : ''}${px}px "Noto Naskh Arabic","Noto Sans Arabic",system-ui,sans-serif`;
  const text = (s: string, px: number, xx: number, yy: number, o2: { bold?: boolean; color?: string; align?: CanvasTextAlign; maxW?: number } = {}) => {
    x.font = font(px, o2.bold); x.fillStyle = o2.color ?? '#14221C'; x.direction = isRtl(s) ? 'rtl' : 'ltr';
    x.textAlign = o2.align ?? 'left'; x.fillText(s, xx, yy, o2.maxW);
  };
  x.fillStyle = '#FFFFFF'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#1B6B50'; x.fillRect(0, 0, W, 150);
  text(o.school || 'School', 44, W / 2, 70, { bold: true, color: '#fff', align: 'center', maxW: W - 60 });
  text(`${o.exam}  ·  Result Card`, 30, W / 2, 118, { color: '#E3F1EA', align: 'center', maxW: W - 60 });
  x.strokeStyle = '#DDE3DF'; x.lineWidth = 2; x.strokeRect(20, 170, W - 40, 130);
  text(r.name, 40, W - 44, 220, { bold: true, align: 'right', maxW: W - 90 });
  if (r.father) text(`S/O ${r.father}`, 28, W - 44, 260, { align: 'right', color: '#4b5b53', maxW: W - 90 });
  text(`Class ${o.cls}   ·   Roll ${r.roll}   ·   ${o.date}`, 26, W - 44, 290, { align: 'right', color: '#4b5b53' });
  // table
  let y = top;
  x.fillStyle = '#F4F6F3'; x.fillRect(20, y, W - 40, 56);
  text('Subject', 26, 44, y + 38, { bold: true }); text('Marks', 26, W - 330, y + 38, { bold: true, align: 'center' }); text('Total', 26, W - 200, y + 38, { bold: true, align: 'center' }); text('%', 26, W - 80, y + 38, { bold: true, align: 'center' });
  y += 56;
  for (const s of r.subjects) {
    x.strokeStyle = '#DDE3DF'; x.beginPath(); x.moveTo(20, y + rowH); x.lineTo(W - 20, y + rowH); x.stroke();
    const low = s.got !== null && (s.got / s.total) * 100 < PASS_PCT;
    text(s.subject, 28, 44, y + 42, { maxW: 380 });
    text(s.got === null ? 'Absent' : String(s.got), 28, W - 330, y + 42, { align: 'center', bold: true, color: low || s.got === null ? '#A15C07' : '#14221C' });
    text(String(s.total), 28, W - 200, y + 42, { align: 'center' });
    text(s.got === null ? '-' : String(Math.round((s.got / s.total) * 100)), 28, W - 80, y + 42, { align: 'center' });
    y += rowH;
  }
  y += 40;
  x.fillStyle = r.pass ? '#E3F1EA' : '#FFF3E0'; x.fillRect(20, y, W - 40, 150);
  text(`Total  ${r.got} / ${r.max}`, 34, 44, y + 52, { bold: true });
  text(`${r.pct}%   Grade ${r.grade}`, 34, 44, y + 100, { bold: true, color: '#1B6B50' });
  text(r.max > 0 ? `Position ${r.rank}` : '', 34, W - 44, y + 52, { bold: true, align: 'right' });
  text(r.max === 0 ? '' : r.pass ? 'Result: PASS' : 'Result: needs improvement', 30, W - 44, y + 100, { bold: true, align: 'right', color: r.pass ? '#1B6B50' : '#A15C07' });
  text('Signature of Head Teacher: ____________', 24, 44, y + 138, { color: '#4b5b53' });
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('card'))), 'image/png'));
}

/** Opens the phone's Share sheet with the card, so it can go to WhatsApp. Without file sharing the card is downloaded instead. */
export async function shareCard(blob: Blob, name: string, caption: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], `${name}.png`, { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], text: caption }); return 'shared'; }
    catch (e) { if ((e as Error).name === 'AbortError') return 'cancelled'; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${name}.png`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return 'downloaded';
}
