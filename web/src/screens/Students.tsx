import { useState } from 'react';
import { queueRecord } from '../sync';
import { sessionOf } from '../api';
import { useT } from '../i18n';
import { Conn } from '../conn';
import { CLASS_NAMES, Student, newId, useClassData } from '../exams';

const clean = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 60);

/** The head keeps one list of students per class. Test marks and result cards are built on it. */
export function StudentRegister({ conn }: { conn: Conn }) {
  const { t } = useT();
  const emis = sessionOf(conn.token)?.emis ?? '';
  const [cls, setCls] = useState('V');
  const { students } = useClassData(emis, cls);
  const [name, setName] = useState(''), [father, setFather] = useState(''), [phone, setPhone] = useState(''), [paste, setPaste] = useState('');

  async function save(list: Student[]) {
    await queueRecord(emis, 'Students', cls, { students: list.slice(0, 200) });
    conn.flash(conn.online ? t('savedSending') : t('savedOffline')); void conn.sync();
  }
  const addOne = async () => {
    if (!clean(name)) return;
    await save([...students, { id: 's' + newId(), name: clean(name), father: clean(father) || undefined, phone: clean(phone) || undefined }]);
    setName(''); setFather(''); setPhone('');
  };
  const addMany = async () => {
    const add = paste.split('\n').map((l) => l.split(/[,،\t]/)).map(([n, f, p]) => ({ n: clean(n ?? ''), f: clean(f ?? ''), p: clean(p ?? '') })).filter((x) => x.n)
      .map((x, i) => ({ id: 's' + newId() + i, name: x.n, father: x.f || undefined, phone: x.p || undefined }));
    if (!add.length) return;
    await save([...students, ...add]); setPaste('');
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="card">
        <label className="text-sm font-semibold">{t('cls')}
          <select className="field mt-1 w-full" value={cls} onChange={(e) => setCls(e.target.value)}>{CLASS_NAMES.map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <div className="text-sm text-[#4b5b53]">{students.length} {t('stCount')}</div>
        <div className="flex flex-col gap-2">
          <input className="field" placeholder={t('stName')} value={name} onChange={(e) => setName(e.target.value)} />
          <input className="field" placeholder={t('stFather')} value={father} onChange={(e) => setFather(e.target.value)} />
          <input className="field" inputMode="tel" dir="ltr" placeholder={t('stPhone')} value={phone} onChange={(e) => setPhone(e.target.value)} />
          <button className="btn" onClick={addOne}>{t('add')}</button>
        </div>
        <details className="text-sm"><summary className="font-semibold">{t('stPaste')}</summary>
          <textarea aria-label={t('stPaste')} className="field w-full mt-2 min-h-[120px]" value={paste} onChange={(e) => setPaste(e.target.value)} />
          <button className="btn-ghost mt-2" onClick={addMany}>{t('stAddAll')}</button>
        </details>
      </div>
      <div className="card !gap-0">
        {students.length === 0 && <div className="text-sm">{t('stNoneC')}</div>}
        {students.map((s, i) => (
          <div key={s.id} className="flex items-center gap-2 border-t first:border-t-0 border-line py-2">
            <span className="w-8 text-sm text-[#4b5b53]">{i + 1}</span>
            <div className="flex-1 min-w-0"><div className="truncate">{s.name}</div>{(s.father || s.phone) && <div className="text-xs text-[#4b5b53] truncate">{s.father}{s.father && s.phone ? ' · ' : ''}<span dir="ltr">{s.phone}</span></div>}</div>
            <button className="btn-ghost !min-h-[36px] text-sm" onClick={() => save(students.filter((x) => x.id !== s.id))}>{t('del')}</button>
          </div>
        ))}
      </div>
    </div>
  );
}
