import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Container, Lock, Server, Settings, UserPlus } from 'lucide-react';
import { getSelection } from '../services/selection.js';
import { getMe } from '../api/me.js';
import { getSettings } from '../api/settings.js';
import Toast from '../components/Toast.jsx';
import SystemTab from '../components/settings/SystemTab.jsx';
import PathsTab from '../components/settings/PathsTab.jsx';
import UsersTab from '../components/settings/UsersTab.jsx';

const TABS = [
  { id: 'system', icon: Server, adminOnly: true },
  { id: 'paths', icon: Container, adminOnly: false },
  { id: 'users', icon: UserPlus, adminOnly: true },
];

export default function SettingsPage() {
  const { t } = useTranslation();
  const [selection] = useState(() => getSelection());
  const userId = selection?.id ?? null;
  const [me, setMe] = useState(null);
  const [loadingMe, setLoadingMe] = useState(true);
  const [snapshot, setSnapshot] = useState(null);
  const [tab, setTab] = useState(null);
  const [toast, setToast] = useState(null);
  const toastSeq = useRef(0);

  const showToast = (message, variant = 'error') => {
    toastSeq.current += 1;
    setToast({ id: toastSeq.current, message, variant });
  };
  const dismissToast = (id) => setToast((current) => (current?.id === id ? null : current));

  useEffect(() => {
    if (!userId) {
      setMe(null);
      setLoadingMe(false);
      return undefined;
    }
    let cancelled = false;
    setLoadingMe(true);
    getMe(userId)
      .then((data) => { if (!cancelled) setMe(data); })
      .catch(() => { if (!cancelled) setMe(null); })
      .finally(() => { if (!cancelled) setLoadingMe(false); });
    getSettings()
      .then((data) => { if (!cancelled) setSnapshot(data ?? null); })
      .catch(() => { if (!cancelled) setSnapshot(null); });
    return () => { cancelled = true; };
  }, [userId]);

  const isAdmin = me?.isAdmin === true;
  const effectiveTab = (() => {
    const wanted = tab ?? (isAdmin ? 'system' : 'paths');
    const tabDef = TABS.find((entry) => entry.id === wanted);
    if (!tabDef) return isAdmin ? 'system' : 'paths';
    if (tabDef.adminOnly && !isAdmin) return isAdmin ? 'system' : 'paths';
    return wanted;
  })();

  return (
    <main className="settings">
      <div className="settings__container">
        <header className="settings__head">
          <span className="settings__brand" aria-hidden="true"><Settings size={22} /></span>
          <h1 className="settings__title">{t('settings.title')}</h1>
        </header>

        <nav className="settings__tabs" role="tablist" aria-label={t('settings.title')}>
          {TABS.map((entry) => {
            const locked = entry.adminOnly && !isAdmin;
            return (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={effectiveTab === entry.id && !locked}
                className={`settings__tab${effectiveTab === entry.id && !locked ? ' settings__tab--active' : ''}${locked ? ' settings__tab--locked' : ''}`}
                title={locked ? t('settings.adminNotice') : undefined}
                disabled={locked}
                onClick={() => !locked && setTab(entry.id)}
              >
                <entry.icon size={16} aria-hidden="true" />
                <span>{t(`settings.${entry.id}`)}</span>
                {locked ? <Lock size={12} className="settings__tab-lock" aria-hidden="true" /> : null}
              </button>
            );
          })}
        </nav>

        {!isAdmin && !loadingMe ? (
          <p className="settings__notice" role="note">
            {t('settings.adminNotice')}
          </p>
        ) : null}

        {loadingMe ? (
          <p className="settings-hint">{t('settings.loading')}</p>
        ) : (
          <div className="settings__panel" role="tabpanel">
            {effectiveTab === 'system' && isAdmin ? (
              <SystemTab snapshot={snapshot} onToast={showToast} onSnapshot={setSnapshot} />
            ) : null}
            {effectiveTab === 'paths' ? <PathsTab snapshot={snapshot} /> : null}
            {effectiveTab === 'users' && isAdmin ? <UsersTab onToast={showToast} /> : null}
          </div>
        )}
      </div>
      <Toast toast={toast} onDismiss={dismissToast} variant={toast?.variant ?? 'error'} />
    </main>
  );
}
