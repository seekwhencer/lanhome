import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import { Check, HouseWifi, Pencil, Settings } from 'lucide-react';
import { getSelection } from '../services/selection.js';
import { getMe } from '../api/me.js';
import { useDicebearDataUri } from '../hooks/useDicebearDataUri.js';
import { parseDicebearAvatar } from '../services/dicebear.js';
import LanguageSwitcher from './LanguageSwitcher.jsx';

function Avatar({ avatar, name }) {
  const dicebear = parseDicebearAvatar(avatar);
  const uri = useDicebearDataUri(dicebear?.style, dicebear?.seed, 64);
  if (dicebear && uri) {
    return <img className="topnav__avatar" src={uri} alt={name || ''} />;
  }
  return <span className="topnav__avatar topnav__avatar--icon" aria-hidden="true" />;
}

export default function TopNav({ editMode = false, onToggleEdit }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [selection] = useState(() => getSelection());
  const [me, setMe] = useState(null);

  useEffect(() => {
    if (!selection?.id) return undefined;
    let cancelled = false;
    getMe(selection.id)
      .then((data) => { if (!cancelled) setMe(data); })
      .catch(() => setMe(null));
    return () => { cancelled = true; };
  }, [selection?.id]);

  const name = me?.settings?.name || me?.name || '';
  const avatar = me?.settings?.avatar ?? me?.avatar ?? '';
  const onHome = location.pathname.startsWith('/home');
  const onSettings = location.pathname.startsWith('/settings');

  return (
    <header className="topnav">
      <Link to="/home" className="topnav__brand" aria-label={t('topnav.brand')}>
        <HouseWifi size={22} className="icon" />
        <span className="topnav__brand-name">{t('topnav.brand')}</span>
      </Link>
      <div className="topnav__spacer" />
      <button
        type="button"
        className="topnav__user"
        onClick={() => navigate('/picker')}
        aria-label={t('topnav.changeUser')}
        title={t('topnav.changeUser')}
      >
        <Avatar avatar={avatar} name={name} />
        <span className="topnav__user-name">{name || '…'}</span>
      </button>
      <Link
        to="/settings"
        className={`btn btn--ghost topnav__settings${onSettings ? ' topnav__settings--active' : ''}`}
        aria-label={t('topnav.settings')}
        title={t('topnav.settings')}
        aria-current={onSettings ? 'page' : undefined}
      >
        <Settings size={18} className="icon" />
      </Link>
      {onHome && (
        <button
          type="button"
          className={`btn topnav__edit${editMode ? ' btn--primary' : ' btn--ghost'}`}
          onClick={() => onToggleEdit?.()}
          aria-pressed={editMode}
          title={editMode ? t('home.done') : t('home.edit')}
        >
          <span aria-hidden="true">{editMode ? <Check size={16} /> : <Pencil size={16} />}</span>
          <span className="topnav__edit-label">{editMode ? t('home.done') : t('home.edit')}</span>
        </button>
      )}
      <LanguageSwitcher />
    </header>
  );
}