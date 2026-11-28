import { useEffect, useState } from 'react';
import { setLang, useT } from './i18n';
import { useConn } from './conn';
import { sessionOf } from './api';
import { Home, Page } from './screens/Home';
import { Overview } from './screens/Overview';
import { PresenceScreen } from './screens/Presence';
import { AttendanceReport } from './screens/AttendanceReport';
import { ImportScreen } from './screens/Import';
import { CheckinScreen } from './screens/Checkin';
import { LoginPage } from './screens/Account';
import { Settings } from './screens/Settings';
import { FaceScan } from './screens/FaceScan';
import { FaceEnrol } from './screens/FaceEnrol';
import { StudentAttendance } from './screens/StudentAttendance';
import { StaffInbox, StaffManage } from './screens/StaffRequests';
import { MonthlySummary } from './screens/MonthlySummary';

const TITLES = { overview: 'overview', presence: 'presence', checkin: 'checkin', scan: 'faceScan', enrol: 'enrolFaces', import: 'import', settings: 'settings', studentAtt: 'studentAtt', staff: 'teachersTile', staffReq: 'staffReqTile', monthly: 'monthlyTile' } as const;

export function App() {
  const { t, lang } = useT();
  const conn = useConn();
  const [page, setPage] = useState<Page>('home');
  const signedIn = !!conn.token && !!sessionOf(conn.token);
  // The phone's Back button goes to the previous page instead of leaving the app.
  const go = (p: Page) => { history.pushState({ p }, ''); setPage(p); };
  useEffect(() => {
    const f = (e: PopStateEvent) => setPage((e.state?.p as Page) ?? 'home');
    addEventListener('popstate', f); return () => removeEventListener('popstate', f);
  }, []);
  const signOut = async () => { await conn.saveAuth(conn.url, ''); setPage('home'); };
  const isAeo = sessionOf(conn.token)?.role === 'aeo';

  return (
    <div className={`${signedIn && isAeo && page === 'presence' ? 'max-w-4xl' : 'max-w-xl'} mx-auto min-h-screen flex flex-col`}>
      <header className="flex items-center justify-between gap-2 px-4 pt-4">
        {signedIn && page !== 'home'
          ? <button className="btn-ghost !min-h-[40px] !px-3 text-sm" onClick={() => history.back()}>{lang === 'ur' ? '→' : '←'} {t('back')}</button>
          : <h1 className="text-xl font-bold text-brand">{t('appName')}</h1>}
        <div className="flex gap-2">
          <button className="btn-ghost !min-h-[40px] !px-3 text-sm" onClick={() => setLang(lang === 'ur' ? 'en' : 'ur')}>{t('language')}</button>
          {signedIn && <button className="btn-ghost !min-h-[40px] !px-3 text-sm" onClick={signOut}>{t('signOut')}</button>}
        </div>
      </header>
      {signedIn && page !== 'home' && <h2 className="px-4 pt-2 text-lg font-bold">{t(page === 'presence' && isAeo ? 'attReport' : TITLES[page as keyof typeof TITLES])}</h2>}
      {conn.toast && <div role="status" className="fixed top-2 left-1/2 -translate-x-1/2 z-50 bg-brand text-white font-semibold rounded-xl px-4 py-3 shadow-lg max-w-[92vw] text-center">{conn.toast}</div>}
      {signedIn && (
        <div className={`px-4 text-sm flex flex-wrap items-center gap-x-2 ${conn.online ? 'text-brand' : 'text-warn'}`}>
          <span>{conn.online ? t('online') : t('offline')}</span>
          <span>· {conn.pending} {t('waiting')}</span>
          {conn.syncing ? <span className="animate-pulse">· {t('syncing')}</span>
            : conn.error && conn.online ? <span className="text-warn font-semibold">· {t('failedShort')} <button className="underline" onClick={() => void conn.sync(true)}>{t('retry')}</button></span>
            : conn.lastOk ? <span>· {t('synced')} {new Date(conn.lastOk).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span> : null}
        </div>
      )}
      <main className="flex-1 p-4 pb-10">
        {!signedIn ? <LoginPage conn={conn} /> : (
          <>
            {page === 'home' && <Home conn={conn} go={go} />}
            {page === 'overview' && <Overview conn={conn} />}
            {page === 'presence' && (isAeo ? <AttendanceReport conn={conn} /> : <PresenceScreen conn={conn} />)}
            {page === 'studentAtt' && <StudentAttendance conn={conn} />}
            {page === 'monthly' && <MonthlySummary conn={conn} />}
            {page === 'staff' && !isAeo && <StaffManage conn={conn} />}
            {page === 'staffReq' && isAeo && <StaffInbox conn={conn} go={go} />}
            {page === 'checkin' && <CheckinScreen conn={conn} />}
            {page === 'scan' && !isAeo && <FaceScan conn={conn} go={go} />}
            {page === 'enrol' && isAeo && <FaceEnrol conn={conn} />}
            {page === 'import' && isAeo && <ImportScreen conn={conn} />}
            {page === 'settings' && isAeo && <Settings conn={conn} />}
          </>
        )}
      </main>
    </div>
  );
}
