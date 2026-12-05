import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Settings, User } from 'lucide-react';
import { getUsers } from '../api/users.js';
import { getMe } from '../api/me.js';
import { getSelection, setSelection } from '../services/selection.js';
import { applyUserTheme } from '../services/theme.js';
import { useDicebearDataUri } from '../hooks/useDicebearDataUri.js';
import { parseDicebearAvatar } from '../services/dicebear.js';

function UserAvatar({ avatar, size = 88 }) {
  const dicebear = parseDicebearAvatar(avatar);
  const uri = useDicebearDataUri(dicebear?.style, dicebear?.seed, size * 2);
  if (dicebear && uri) {
    return <img src={uri} alt="" />;
  }
  return null;
}

function BrandAvatar({ avatar }) {
  const dicebear = parseDicebearAvatar(avatar);
  const uri = useDicebearDataUri(dicebear?.style, dicebear?.seed, 256);
  return uri ? <img className="picker__brand-avatar" src={uri} alt="" /> : <User size={30} />;
}

export default function PickerScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selecting, setSelecting] = useState(null);
  const [selection] = useState(() => getSelection());

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await getUsers();
      setUsers(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err?.message || t('errors.loadUsers'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const current = selection ? users.find((u) => u.id === selection.id) : null;

  const handleSelect = async (user) => {
    if (selecting) return;
    setSelecting(user.id);
    try {
      setSelection(user.id);
      let settings = null;
      try {
        const me = await getMe(user.id);
        settings = me?.settings ?? null;
      } catch {
        settings = null;
      }
      if (settings) applyUserTheme(settings);
      navigate('/home', { replace: true });
    } finally {
      setSelecting(null);
    }
  };

  return (
    <main className="picker">
      <div className="picker__card">
        {selection ? (
          <div className="picker__current">
            <div className="picker__brand"><BrandAvatar avatar={current?.avatar} /></div>
            <h1 className="picker__current-name">{current?.name || selection.id}</h1>
            <button
              type="button"
              className="picker__current-gear"
              onClick={() => navigate('/profile')}
              aria-label={t('picker.openProfile')}
              title={t('picker.openProfile')}
            >
              <Settings size={20} />
            </button>
          </div>
        ) : (
          <h1 className="picker__title">{t('picker.title')}</h1>
        )}
        

        {loading && <p className="picker__hint">{t('picker.loading')}</p>}

        {!loading && error && (
          <div className="picker__error" role="alert">
            <p>{error}</p>
            <button type="button" className="btn btn--primary" onClick={load}>{t('picker.retry')}</button>
          </div>
        )}

        {!loading && !error && users.length === 0 && (
          <p className="picker__hint">{t('picker.empty')}</p>
        )}

        {!loading && !error && users.length > 0 && (
          <ul className="picker__users">
            {users.map((user) => (
              <li key={user.id}>
                <button
                  type="button"
                  className="picker__user"
                  onClick={() => handleSelect(user)}
                  disabled={selecting === user.id}
                >
                  <span className="picker__user-avatar">
                    <UserAvatar avatar={user.avatar} />
                  </span>
                  <span className="picker__user-name">{user.name || user.id}</span>
                  {user.isAdmin && <span className="badge badge--admin">{t('picker.adminBadge')}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="picker__subtitle">{t('picker.selectUser')}</p>
      </div>
    </main>
  );
}
