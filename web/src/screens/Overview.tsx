import { db } from '../db';
import { useLiveQuery } from '../live';
import { sessionOf } from '../api';
import { useT } from '../i18n';
import { localDay } from '../conn';

interface SchoolData { basic: Record<string, string>; enrolment: { total: number }[]; teachingPosts: { sanctioned: number; filledMale: number; filledFemale: number }[] }
interface PresenceData { working: number; present: number; absent?: { name: string; reason: string }[] }

export function Overview({ conn }: { conn: { token: string } }) {
  const { t } = useT();
  const rows = useLiveQuery(() => db.records.toArray(), []);
  const today = localDay();
  const mine = sessionOf(conn.token)?.emis;
  const schools = rows.filter((r) => r.table === 'Schools' && !r.deleted && (!mine || r.key.startsWith(mine + '|')));
  if (schools.length === 0) return <div className="card">{t('noSchools')}</div>;
  return (
    <div className="flex flex-col gap-3">
      {schools.map((r) => {
        const d = r.data as SchoolData; const emis = r.key.split('|')[0];
        const pr = rows.find((x) => x.table === 'StaffPresence' && x.key === `${emis}|${today}`)?.data as PresenceData | undefined;
        const cur = rows.find((x) => x.table === 'Enrolment' && x.key === `${emis}|current` && !x.deleted)?.data as { classes?: { boys: number; girls: number }[] } | undefined;
        const students = cur?.classes ? cur.classes.reduce((a, c) => a + c.boys + c.girls, 0) : d.enrolment.reduce((a, c) => a + c.total, 0);
        const sanc = d.teachingPosts.reduce((a, p) => a + p.sanctioned, 0), fill = d.teachingPosts.reduce((a, p) => a + p.filledMale + p.filledFemale, 0);
        return (
          <div key={r.id} className="card">
            <div className="font-semibold">{d.basic.name}</div>
            <div className="text-sm text-[#4b5b53]">EMIS {emis} · {t('students')} {students} · {t('teachers')} {fill}/{sanc}</div>
            <div className={pr ? 'text-brand text-sm font-semibold' : 'text-warn text-sm'}>
              {t('today')}: {pr ? `${t('present')} ${pr.present}/${pr.working}${pr.absent?.length ? ` · ${t('absent')} ${pr.absent.length}` : ''}` : t('notSent')}
            </div>
          </div>
        );
      })}
    </div>
  );
}
