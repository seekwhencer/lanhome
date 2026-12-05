import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { User } from 'lucide-react';
import { getSelection } from '../services/selection.js';
import Toast from '../components/Toast.jsx';
import UserTab from '../components/settings/UserTab.jsx';

export default function ProfilePage() {
  const { t } = useTranslation();
  const [selection] = useState(() => getSelection());
  const userId = selection?.id ?? null;
  const [toast, setToast] = useState(null);
  const toastSeq = useRef(0);

  const showToast = (message, variant = 'error') => {
    toastSeq.current += 1;
    setToast({ id: toastSeq.current, message, variant });
  };
  const dismissToast = (id) => setToast((current) => (current?.id === id ? null : current));

  return (
    <main className="settings">
      <div className="settings__container">
        <header className="settings__head">
          <span className="settings__brand" aria-hidden="true"><User size={22} /></span>
          <h1 className="settings__title">{t('profile.title')}</h1>
        </header>

        <div className="settings__panel">
          <UserTab userId={userId} onToast={showToast} />
        </div>
      </div>
      <Toast toast={toast} onDismiss={dismissToast} variant={toast?.variant ?? 'error'} />
    </main>
  );
}