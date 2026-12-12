import { useState } from 'react';
import { blockReason, CensusProfile, filenameWarning, parseCensus, summarise } from '../census';
import { queueRecord } from '../sync';
import { call } from '../api';
import { useT } from '../i18n';
import { Conn } from '../conn';
import { parseSchoolList, profileFor, ListedSchool } from '../schoolList';

interface Parsed { file: string; p: CensusProfile; extra: string | null; ok: boolean; blocked?: string }

export function ImportScreen({ conn }: { conn: Conn }) {
  const { t } = useT();
  const [items, setItems] = useState<Parsed[]>([]);
  const [done, setDone] = useState(0);
  const [paste, setPaste] = useState((import.meta.env.VITE_SCHOOLS as string | undefined)?.replace(/\\n/g, '\n') ?? '');
  const [list, setList] = useState<ListedSchool[]>([]), [warn, setWarn] = useState<string[]>([]), [busy, setBusy] = useState('');

  function readList() { const r = parseSchoolList(paste); setList(r.schools); setWarn(r.warnings); }
  async function importList() {
    let n = 0;
    for (const sc of list) {
      setBusy(`${n + 1} / ${list.length}`);
      if (conn.online && conn.token && conn.url) { try { await call(conn.url, { action: 'school.provision', token: conn.token, emis: sc.emis, name: sc.name }, 60000); } catch { /* the first sync will retry it */ } }
      await queueRecord(sc.emis, 'Schools', 'profile', profileFor(sc));
      n++;
    }
    setBusy(''); setList([]); setPaste(''); setDone(n);
    conn.flash(t('imported') + ': ' + n);
    void conn.sync();
  }

  async function pick(files: FileList | null) {
    if (!files) return;
    const out: Parsed[] = [];
    for (const f of Array.from(files)) {
      try { const p = parseCensus(await f.text()); const b = blockReason(p); out.push({ file: f.name, p, extra: filenameWarning(f.name, p), ok: !b, blocked: b ?? undefined }); }
      catch { out.push({ file: f.name, p: parseCensus(''), extra: null, ok: false }); }
    }
    // Two files for the same EMIS: keep both visible, import only the first so a stray copy cannot overwrite.
    const seen = new Set<string>();
    setItems(out.map((x) => { if (x.ok && seen.has(x.p.emis)) return { ...x, ok: false, extra: `Duplicate of ${x.p.emis} in this batch, skipped.` }; seen.add(x.p.emis); return x; }));
    setDone(0);
  }
  async function importAll() {
    let n = 0;
    for (const it of items) {
      if (!it.ok) continue;
      const { emis } = it.p;
      // Create the school's own workbook now, one request per school, so no single sync has to wait for several.
      if (conn.online && conn.token && conn.url) { try { await call(conn.url, { action: 'school.provision', token: conn.token, emis, name: it.p.basic.name || '' }, 60000); } catch { /* the first sync will retry it */ } }
      await queueRecord(emis, 'Schools', 'profile', { basic: it.p.basic, enrolment: it.p.enrolment, enrolmentTotal: it.p.enrolmentTotal, teachingPosts: it.p.teachingPosts, nonTeachingPosts: it.p.nonTeachingPosts, importedAt: Date.now() });
      for (const tc of it.p.teachers) await queueRecord(emis, 'Staff', tc.persNo, { name: tc.name, gender: tc.gender, designation: tc.designation });
      n++;
    }
    setDone(n); setItems([]);
    conn.flash(t('imported') + ': ' + n);
    void conn.sync();
  }
  return (
    <div className="flex flex-col gap-3">
      <label className="card">
        <b>{t('chooseFiles')}</b>
        <input type="file" accept=".html,text/html" multiple onChange={(e) => pick(e.target.files)} />
      </label>
      <div className="card flex flex-col gap-2">
        <b>{t('listTitle')}</b>
        <div className="text-sm text-[#4b5b53]">{t('listHint')}</div>
        <textarea className="field" rows={5} dir="ltr" value={paste} onChange={(e) => { setPaste(e.target.value); setList([]); }} aria-label={t('listTitle')} />
        <button className="btn-ghost" onClick={readList} disabled={!paste.trim()}>{t('listRead')}</button>
        {warn.map((w, i) => <div key={i} className="text-sm text-warn">⚠ {w}</div>)}
        {list.length > 0 && <>
          <div className="text-sm">{t('listFound')}: <b>{list.length}</b> · {list.slice(0, 3).map((x) => x.name).join(', ')}…</div>
          <button className="btn" onClick={importList} disabled={!!busy}>{busy || `${t('importSelected')} (${list.length})`}</button>
        </>}
      </div>
      {items.map((it, i) => {
        const s = summarise(it.p);
        return (
          <div key={i} className="card">
            <div className="font-semibold">{it.p.basic.name || it.file}</div>
            <div className="text-sm text-[#4b5b53]">EMIS {it.p.emis || '?'} · {it.p.basic.markaz || '-'} · {t('students')} {s.students} · {t('teachers')} {s.teachers} ({t('filled')} {s.filled}/{s.sanctioned})</div>
            {[it.extra, ...it.p.warnings].filter(Boolean).map((w, j) => <div key={j} className="text-sm text-warn">⚠ {w}</div>)}
            {it.blocked && <div className="text-sm text-warn font-semibold">✗ {it.blocked} Not imported.</div>}
            {!it.ok && !it.blocked && <div className="text-sm text-warn">✗ {t('checkBefore')}</div>}
          </div>
        );
      })}
      {items.length > 0 && <button className="btn" onClick={importAll}>{t('importSelected')} ({items.filter((x) => x.ok).length})</button>}
      {done > 0 && <div role="status" className="text-brand font-semibold">{t('imported')}: {done}</div>}
    </div>
  );
}
