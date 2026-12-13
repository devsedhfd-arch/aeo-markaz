import { useEffect, useState } from 'react';
import { call, sessionOf } from '../api';
import { db } from '../db';
import { useLiveQuery } from '../live';
import { Key, useT } from '../i18n';
import { Conn, localDay } from '../conn';
import { gb, useUsage } from '../storage';

export type Page = 'home' | 'overview' | 'presence' | 'checkin' | 'scan' | 'enrol' | 'import' | 'settings' | 'studentAtt' | 'staff' | 'staffReq' | 'monthly' | 'students' | 'tests' | 'tlogins' | 'finance';

interface Mod { k: Key; icon: string; page?: Page; only?: 'head' | 'aeo' }
/** The school head's app comes first. A module with a page is live; the others show as Soon, to the head only, until they are built. The AEO sees live modules only. */
const GROUPS: { title: Key; aeoOnly?: boolean; items: Mod[] }[] = [
  { title: 'gAttendance', items: [{ k: 'presence', icon: '📋', page: 'presence' }, { k: 'overview', icon: '🏫', page: 'overview' }, { k: 'studentAtt', icon: '🧒', page: 'studentAtt' as Page }, { k: 'monthlyTile', icon: '🗓️', page: 'monthly' }, { k: 'teachersTile', icon: '👩‍🏫', page: 'staff', only: 'head' }, { k: 'enrolFaces', icon: '🧑‍💼', page: 'enrol', only: 'head' }, { k: 'staffReqTile', icon: '📬', page: 'staffReq', only: 'aeo' }] },
  { title: 'gSchool', items: [{ k: 'timetable', icon: '🗓️' }, { k: 'diary', icon: '📓' }, { k: 'exTile', icon: '📝', page: 'tests', only: 'head' }, { k: 'stuTile', icon: '🧑‍🎓', page: 'students', only: 'head' }, { k: 'tlTile', icon: '🔑', page: 'tlogins', only: 'head' }, { k: 'studentReports', icon: '🎓' }] },
  { title: 'gMoney', items: [{ k: 'finance', icon: '💰', page: 'finance' }, { k: 'bills', icon: '💡' }] },
  { title: 'gTalk', items: [{ k: 'whatsapp', icon: '💬' }, { k: 'parents', icon: '👪' }, { k: 'teacherPortal', icon: '👩‍🏫' }] },
  { title: 'gReports', items: [{ k: 'aiCharts', icon: '📊' }, { k: 'dataRequests', icon: '📨' }] },
  { title: 'gAdmin', aeoOnly: true, items: [{ k: 'checkin', icon: '📱', page: 'checkin' }, { k: 'import', icon: '📥', page: 'import' }, { k: 'settings', icon: '⚙️', page: 'settings' }] },
];

/** The first page after sign-in. The attendance button is the biggest; the rest are smaller. */
export function Home({ conn, go }: { conn: Conn; go: (p: Page) => void }) {
  const { t } = useT();
  const s = sessionOf(conn.token);
  const rows = useLiveQuery(() => db.records.toArray(), []);
  const isAeo = s?.role === 'aeo';
  const ro = !!s?.ro;
  const isTeacher = s?.role === 'teacher';
  const usage = useUsage(conn, isAeo && !s?.guest);
  const [totpOn, setTotpOn] = useState(true);
  useEffect(() => { if (isAeo && !ro) call<{ totp?: boolean }>(conn.url, { action: 'ping' }, 15000).then((p) => setTotpOn(!!p.totp)).catch(() => undefined); }, [isAeo, conn.url]);

  const today = localDay();
  const pendingReq = rows.filter((r) => r.table === 'StaffRequests' && !r.deleted && (r.data as { status?: string }).status === 'pending').length;
  const staff = (e: string) => rows.filter((r) => r.table === 'Staff' && r.key.startsWith(e + '|') && !r.deleted).length;
  const here = (e: string) => new Set(rows.filter((r) => r.table === 'CheckIns' && !r.deleted && r.key.startsWith(`${e}|${today}|`)).map((r) => r.key)).size;
  const school = s?.emis ? (rows.find((r) => r.table === 'Schools' && r.key.startsWith(s.emis + '|'))?.data as { basic: { name: string } } | undefined)?.basic.name : undefined;
  const line = s?.emis ? `${here(s.emis)} / ${staff(s.emis)}` : '';

  if (isTeacher) return (
    <div className="flex flex-col gap-3">
      <div><div className="text-lg font-bold">{school ?? s?.emis}</div><div className="text-sm text-[#4b5b53]">{t('roleTeacher')} {s?.tid} · {(s?.cls ?? []).join(', ')}</div></div>
      <button className="card !items-start !gap-1 min-h-[110px] text-start" onClick={() => go('tests')}>
        <span className="text-3xl" aria-hidden>📝</span><span className="text-lg font-bold">{t('exTile')}</span>
      </button>
    </div>
  );
  return (
    <div className="flex flex-col gap-3">
      <div>
        <div className="text-lg font-bold">{isAeo ? t('welcomeAeo') : school ?? s?.emis}</div>
        {!isAeo && <div className="text-sm text-[#4b5b53]">{t('roleHead')} · {s?.emis}</div>}
      </div>
      {isAeo && !ro && usage && usage.level !== 'ok' && (
        <button className="card !bg-[#FFF7E6] !border-warn text-start" onClick={() => go('settings')}>
          <b className="text-warn">{gb(usage.used)} / {gb(usage.cap)} GB</b> <span className="text-sm">{usage.level === 'urgent' ? t('stUrgent') : t('stWarn')}</span>
        </button>
      )}
      {isAeo && !ro && !s?.guest && !totpOn && (
        <button className="card !bg-[#FFF7E6] !border-warn text-start" onClick={() => go('settings')}>
          <b className="text-warn">{t('secure')}</b><span className="text-sm">{t('secureHint')}</span>
        </button>
      )}
      {!ro && <button className="rounded-2xl bg-brand text-white p-5 text-start flex flex-col gap-1 min-h-[132px]" onClick={() => go(isAeo ? 'enrol' : 'scan')}>
        <span className="text-4xl" aria-hidden>{isAeo ? '🧑‍💼' : '🙂'}</span>
        <span className="text-xl font-bold">{isAeo ? t('enrolFaces') : t('faceScan')}</span>
        <span className="text-sm opacity-90">{isAeo ? t('enrolHint') : `${t('today')}: ${line} ${t('here')}`}</span>
      </button>}
      {GROUPS.filter((g) => !g.aeoOnly || (isAeo && !ro)).map((g) => ({ ...g, items: g.items.filter((m) => (m.page || !isAeo) && !(ro && (m.k === 'staffReqTile')) && (!m.only || m.only === (isAeo ? 'aeo' : 'head'))) })).filter((g) => g.items.length).map((g) => (
        <section key={g.title} className="flex flex-col gap-2">
          <h3 className="text-sm font-bold text-[#4b5b53] mt-1">{t(g.title)}</h3>
          <div className="grid grid-cols-2 gap-3">
            {g.items.map((m) => m.page ? (
              <button key={m.k} className="card !items-start !gap-1 min-h-[88px] text-start relative" onClick={() => go(m.page!)}>
                <span className="text-2xl" aria-hidden>{m.icon}</span><span className="font-semibold">{t(isAeo && m.k === 'presence' ? 'attReport' : m.k)}</span>
                {m.k === 'staffReqTile' && pendingReq > 0 && <span className="absolute top-2 end-2 min-w-[22px] text-center text-xs rounded-full bg-warn text-white px-1.5">{pendingReq}</span>}
              </button>
            ) : (
              <button key={m.k} aria-disabled="true" className="card !items-start !gap-1 min-h-[88px] text-start opacity-60 !border-dashed relative"
                onClick={() => conn.flash(`${t(m.k)} ${t('comingSoon')}`)}>
                <span className="text-2xl" aria-hidden>{m.icon}</span><span className="font-semibold">{t(m.k)}</span>
                <span className="absolute top-2 end-2 text-[11px] rounded-full bg-page border border-line px-2">{t('soon')}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
