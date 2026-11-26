import { useEffect, useState } from 'react';
import { call } from '../api';
import { useT } from '../i18n';
import { Conn } from '../conn';
import { PinMaker, TotpSetup } from './Account';

/** AEO only: sync, linking the authenticator app, and PINs for school heads. */
export function Settings({ conn }: { conn: Conn }) {
  const { t } = useT();
  const [totpOn, setTotpOn] = useState<boolean | null>(null);
  useEffect(() => { call<{ totp?: boolean }>(conn.url, { action: 'ping' }, 15000).then((p) => setTotpOn(!!p.totp)).catch(() => setTotpOn(null)); }, [conn.url]);
  return (
    <div className="card">
      <button className="btn-ghost disabled:opacity-60" disabled={conn.syncing} onClick={() => void conn.sync(true)}>{conn.syncing ? '⏳ ' + t('syncing') : t('syncNow')}</button>
      {conn.msg && <div className="text-sm">{conn.msg}</div>}
      {conn.error && <div role="alert" className="text-sm text-warn font-semibold">{conn.error}</div>}
      {totpOn === false && <TotpSetup conn={conn} onLinked={() => setTotpOn(true)} />}
      {totpOn && <div className="text-sm text-brand">✓ {t('authLinked')}</div>}
      <PinMaker conn={conn} />
    </div>
  );
}
