import { useTranslation } from 'react-i18next';

const HEX_RE = /^#[0-9a-f]{6}$/i;

export default function ColorField({ id, label, value, onChange, disabled = false, error }) {
  const { t } = useTranslation();
  const safe = HEX_RE.test(value ?? '') ? value.toLowerCase() : '#3b82f6';
  return (
    <div className="settings-color">
      <label className="settings-color__label" htmlFor={`${id}-text`}>{label}</label>
      <div className="settings-color__row">
        <input
          type="color"
          className="settings-color__native"
          id={`${id}-native`}
          value={safe}
          disabled={disabled}
          onChange={(event) => onChange?.(event.target.value)}
          aria-label={label}
        />
        <input
          type="text"
          className="form-control settings-color__hex"
          id={`${id}-text`}
          value={value ?? ''}
          disabled={disabled}
          maxLength={7}
          spellCheck="false"
          placeholder="#3b82f6"
          onChange={(event) => onChange?.(event.target.value)}
          aria-label={t('settings.colorPicker')}
          aria-invalid={error ? true : undefined}
        />
      </div>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
    </div>
  );
}
