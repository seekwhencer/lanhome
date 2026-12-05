import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import Modal from './Modal.jsx';
import { getIconNames } from '../services/icons.js';

const URL_MAX = 2048;
const LABEL_MAX = 100;
const ICON_MAX = 64;

function isValidHttpUrl(value) {
  if (typeof value !== 'string' || value.trim() === '') return true;
  const trimmed = value.trim();
  if (trimmed.length > URL_MAX) return false;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Add-/Edit-Form for a link node.
 * mode='edit': full form incl. children read-only section; submit sends partial update.
 * mode='add': shallow form (label/url/icon) for a new child.
 */
export default function LinkFormModal({ mode = 'edit', node = null, parentNode = null, submitting = false, submitError = null, onSubmit, onCancel }) {
  const { t } = useTranslation();
  const [label, setLabel] = useState(node?.label ?? '');
  const [url, setUrl] = useState(node?.url ?? '');
  const [icon, setIcon] = useState(node?.icon ?? '');
  const [expanded, setExpanded] = useState(node?.expanded !== false);
  const [validationError, setValidationError] = useState(null);

  const isAdd = mode === 'add';
  const isRootAdd = isAdd && !parentNode;
  const title = isRootAdd ? t('home.addLink') : isAdd ? t('home.addChild') : t('home.editLink');
  const knownIcons = getIconNames();
  const isCustomIcon = icon !== '' && !knownIcons.includes(icon);

  const handleSubmit = (event) => {
    event.preventDefault();
    const trimmedLabel = label.trim();
    if (!trimmedLabel) {
      setValidationError(t('home.form.labelRequired'));
      return;
    }
    if (trimmedLabel.length > LABEL_MAX) {
      setValidationError(t('home.form.labelTooLong'));
      return;
    }
    if (!isValidHttpUrl(url)) {
      setValidationError(t('home.form.urlInvalid'));
      return;
    }
    if (icon.length > ICON_MAX) {
      setValidationError(t('home.form.iconTooLong'));
      return;
    }
    setValidationError(null);
    const payload = {
      label: trimmedLabel,
      url: url.trim(),
      icon: icon.trim(),
    };
    if (!isAdd) payload.expanded = Boolean(expanded);
    onSubmit?.(payload);
  };

  return (
    <Modal label={title} onClose={onCancel} className="modal--form">
      <form onSubmit={handleSubmit}>
        <header className="modal__head">
          <div>
            <h2 className="modal__title">{title}</h2>
            {isAdd && parentNode && (
              <p className="modal__subtitle">{t('home.form.parentLabel')}: {parentNode.label}</p>
            )}
          </div>
          <button type="button" className="modal__close" onClick={onCancel} aria-label={t('home.form.close')}><X size={16} aria-hidden="true" /></button>
        </header>

        <div className="modal__body">
          <div className="form-field">
            <label htmlFor="link-form-label">{t('home.form.label')}</label>
            <input
              id="link-form-label"
              className="form-control"
              type="text"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              maxLength={LABEL_MAX}
              required
              autoFocus
            />
          </div>

          <div className="form-field">
            <label htmlFor="link-form-url">{t('home.form.url')}</label>
            <input
              id="link-form-url"
              className="form-control"
              type="url"
              placeholder="https://…"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              maxLength={URL_MAX}
            />
          </div>

          <div className="form-field">
            <label htmlFor="link-form-icon">{t('home.form.icon')}</label>
            <select
              id="link-form-icon"
              className="form-control"
              value={isCustomIcon ? '__custom' : icon}
              onChange={(event) => {
                const value = event.target.value;
                if (value === '__custom') {
                  setIcon(isCustomIcon ? icon : '');
                } else {
                  setIcon(value);
                }
              }}
            >
              <option value="">—</option>
              {knownIcons.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
              <option value="__custom">{t('home.form.iconCustom')}</option>
            </select>
            {isCustomIcon && (
              <input
                className="form-control form-control--sm"
                type="text"
                value={icon}
                onChange={(event) => setIcon(event.target.value)}
                placeholder={t('home.form.iconNamePlaceholder')}
                maxLength={ICON_MAX}
                aria-label={t('home.form.icon')}
                autoFocus
              />
            )}
          </div>

          {!isAdd && (
            <label className="form-check" htmlFor="link-form-expanded">
              <input
                id="link-form-expanded"
                type="checkbox"
                checked={expanded}
                onChange={(event) => setExpanded(event.target.checked)}
              />
              <span>{t('home.form.expanded')}</span>
            </label>
          )}

          {!isAdd && Array.isArray(node?.children) && node.children.length > 0 && (
            <fieldset className="form-children-readonly">
              <legend>{t('home.form.childrenReadonly')}</legend>
              <ul>
                {node.children.map((child) => (
                  <li key={child.id}>
                    <span className="form-children-readonly__label">{child.label}</span>
                    {child.url && <span className="form-children-readonly__url">{child.url}</span>}
                  </li>
                ))}
              </ul>
              <p className="form-children-readonly__hint">{t('home.form.childrenReadOnlyHint')}</p>
            </fieldset>
          )}

          {(validationError || submitError) && (
            <p className="form-error" role="alert">{validationError || submitError}</p>
          )}
        </div>

        <footer className="modal__foot">
          <button type="button" className="btn btn--ghost" onClick={onCancel} disabled={submitting}>
            {t('home.form.cancel')}
          </button>
          <button type="submit" className="btn btn--primary" disabled={submitting}>
            {submitting ? t('home.form.saving') : t('home.form.save')}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
