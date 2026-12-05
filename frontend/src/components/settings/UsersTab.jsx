import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { createUser, deleteUser, getUsers, updateUser } from '../../api/users.js';
import Modal from '../Modal.jsx';
import Avatar from './Avatar.jsx';

function formatDate(raw) {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw || '—';
  try {
    return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return d.toISOString();
  }
}

export default function UsersTab({ onToast }) {
  const { t } = useTranslation();
  const [users, setUsers] = useState(null);
  const [error, setError] = useState(null);
  const [addName, setAddName] = useState('');
  const [adding, setAdding] = useState(false);
  const [pendingId, setPendingId] = useState(null);
  const [confirmUser, setConfirmUser] = useState(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const list = await getUsers();
      setUsers(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err?.message || t('errors.loadUsers'));
    }
  }, [t]);

  useEffect(() => { load(); }, [load]);

  const onAdd = async () => {
    const name = addName.trim();
    if (!name || adding) return;
    if (name.length > 64) {
      onToast?.(t('settings.userNameTooLong'), 'error');
      return;
    }
    setAdding(true);
    try {
      await createUser({ name });
      setAddName('');
      onToast?.(t('settings.userAdded').replace('{name}', name), 'success');
      await load();
    } catch (err) {
      onToast?.(err?.message || t('settings.userAddFailed'), 'error');
    } finally {
      setAdding(false);
    }
  };

  const onToggleAdmin = async (user) => {
    if (pendingId || user.createdBy === null) return;
    setPendingId(user.id);
    try {
      const updated = await updateUser(user.id, { isAdmin: !user.isAdmin });
      onToast?.((updated.isAdmin ? t('settings.userPromoted') : t('settings.userDemoted')).replace('{name}', user.name ?? user.id), 'success');
      await load();
    } catch (err) {
      onToast?.(err?.message || t('settings.userToggleFailed'), 'error');
    } finally {
      setPendingId(null);
    }
  };

  const onDelete = async () => {
    const target = confirmUser;
    if (!target || pendingId) return;
    setPendingId(target.id);
    try {
      await deleteUser(target.id);
      onToast?.(t('settings.userDeleted').replace('{name}', target.name ?? target.id), 'success');
      setConfirmUser(null);
      await load();
    } catch (err) {
      onToast?.(err?.message || t('settings.userDeleteFailed'), 'error');
    } finally {
      setPendingId(null);
    }
  };

  return (
    <section className="settings-section" aria-label={t('settings.users')}>
      <h2 className="settings-section__title">{t('settings.usersAdd')}</h2>
      <form
        className="users-add"
        onSubmit={(event) => { event.preventDefault(); onAdd(); }}
      >
        <input
          type="text"
          className="form-control"
          value={addName}
          maxLength={64}
          placeholder={t('settings.addUserPlaceholder')}
          aria-label={t('settings.addUserAria')}
          onChange={(event) => setAddName(event.target.value)}
        />
        <button type="submit" className="btn btn--primary" disabled={adding || addName.trim() === ''}>
          {adding ? t('settings.saving') : t('settings.addUser')}
        </button>
      </form>

      <h2 className="settings-section__title">{t('settings.usersList').replace('{count}', String(users?.length ?? 0))}</h2>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      {users === null && !error ? <p className="settings-hint">{t('settings.loading')}</p> : null}
      {users !== null && !error ? (
        users.length === 0 ? (
          <p className="settings-hint">{t('settings.usersEmpty')}</p>
        ) : (
          <ul className="users-list">
            {users.map((user) => {
              const isInitial = user.createdBy === null || user.createdBy === undefined;
              const canDelete = user.isCreator === true;
              const toggleTooltip = isInitial
                ? t('settings.toggleAdminInitialTooltip')
                : user.isAdmin
                  ? t('settings.toggleAdminDemoteTooltip').replace('{name}', user.name ?? user.id)
                  : t('settings.toggleAdminAssignTooltip').replace('{name}', user.name ?? user.id);
              const deleteTooltip = isInitial
                ? t('settings.deleteInitialTooltip')
                : !canDelete
                  ? t('settings.deleteForeignTooltip')
                  : t('settings.deleteUserTooltip').replace('{name}', user.name ?? user.id);
              return (
                <li key={user.id} className="users-row">
                  <span className="users-row__avatar">
                    <Avatar avatar={user.avatar} name={user.name ?? user.id} size={36} />
                  </span>
                  <span className="users-row__meta">
                    <span className="users-row__name">
                      {user.name || user.id}
                      {user.isAdmin ? <span className="badge badge--admin">{t('picker.adminBadge')}</span> : null}
                    </span>
                    <span className="users-row__meta-sub">
                      {t('settings.createdAt')}: {formatDate(user.createdAt)}
                    </span>
                  </span>
                  <span className="users-row__actions">
                    <button
                      type="button"
                      className={`btn btn--ghost btn--sm users-row__toggle${user.isAdmin ? ' btn--primary' : ''}`}
                      title={toggleTooltip}
                      aria-label={toggleTooltip}
                      disabled={isInitial || pendingId === user.id}
                      onClick={() => onToggleAdmin(user)}
                    >
                      {user.isAdmin ? t('settings.adminYes') : t('settings.adminNo')}
                    </button>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm users-row__delete"
                      title={deleteTooltip}
                      aria-label={deleteTooltip}
                      disabled={!canDelete || pendingId === user.id}
                      onClick={() => setConfirmUser(user)}
                    >
                      {t('settings.delete')}
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        )
      ) : null}

      {confirmUser ? (
        <Modal label={t('settings.deleteUserConfirm')} onClose={() => !pendingId && setConfirmUser(null)}>
          <div className="modal__head">
            <h2 className="modal__title">{t('settings.deleteUserConfirmTitle')}</h2>
            <button type="button" className="modal__close" aria-label={t('home.form.close')} onClick={() => !pendingId && setConfirmUser(null)}>
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <p className="delete-confirm__text">
            {t('settings.deleteUserConfirmBody').replace('{name}', confirmUser.name ?? confirmUser.id)}
          </p>
          <div className="modal__foot">
            <button type="button" className="btn" onClick={() => setConfirmUser(null)} disabled={!!pendingId}>{t('home.form.cancel')}</button>
            <button type="button" className="btn btn--danger" onClick={onDelete} disabled={!!pendingId}>
              {pendingId ? t('settings.saving') : t('settings.delete')}
            </button>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}
