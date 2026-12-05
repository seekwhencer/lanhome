import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { countDescendants, flattenTree } from '../utils/tree.js';
import Modal from './Modal.jsx';

/**
 * Confirmation modal for deleting a link node.
 * Shows the node label and the number of descendants that would be removed.
 * If the node has descendants, a (capped) list of everything being deleted is shown.
 */
export default function DeleteConfirmModal({ node, submitting = false, submitError = null, onConfirm, onCancel }) {
  const { t } = useTranslation();
  const descendantCount = countDescendants(node);
  const deletedEntries = descendantCount > 0 ? flattenTree([node]).slice(1) : [];
  const visible = deletedEntries.slice(0, 12);
  const hidden = deletedEntries.length - visible.length;

  return (
    <Modal label={t('home.deleteLink')} onClose={onCancel} className="modal--confirm">
      <div className="modal__head">
        <h2 className="modal__title">{t('home.confirmDeleteTitle')}</h2>
        <button type="button" className="modal__close" onClick={onCancel} aria-label={t('home.form.close')}><X size={16} aria-hidden="true" /></button>
      </div>
      <div className="modal__body">
        <p className="delete-confirm__text">
          {t('home.confirmDeleteText').replace('{label}', node?.label || '?')}
        </p>
        {descendantCount > 0 && (
          <div className="delete-confirm__list">
            <p className="delete-confirm__count">{t('home.deleteDescendantCount').replace('{count}', descendantCount)}</p>
            <ul>
              {visible.map(({ node: n, depth }) => (
                <li key={n.id} style={{ paddingLeft: `${Math.min(depth, 6) * 14}px` }}>
                  {n.label}{n.url ? ` — ${n.url}` : ''}
                </li>
              ))}
              {hidden > 0 && <li className="delete-confirm__more">{t('home.deleteMore').replace('{count}', hidden)}</li>}
            </ul>
          </div>
        )}
        {submitError && <p className="form-error" role="alert">{submitError}</p>}
      </div>
      <footer className="modal__foot">
        <button type="button" className="btn btn--ghost" onClick={onCancel} disabled={submitting}>
          {t('home.form.cancel')}
        </button>
        <button type="button" className="btn btn--danger" onClick={onConfirm} disabled={submitting}>
          {submitting ? t('home.deleting') : t('home.confirmDelete')}
        </button>
      </footer>
    </Modal>
  );
}
