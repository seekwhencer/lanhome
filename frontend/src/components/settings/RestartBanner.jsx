import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';

export default function RestartBanner({ fields, onClose }) {
  const { t } = useTranslation();
  if (!Array.isArray(fields) || fields.length === 0) return null;
  return (
    <div className="restart-banner" role="status">
      <div className="restart-banner__body">
        <span className="restart-banner__title">{t('settings.restartRequired').replace('{fields}', fields.join(', '))}</span>
        <span className="restart-banner__hint">{t('settings.restartRequiredHelp')}</span>
      </div>
      <button type="button" className="restart-banner__close" onClick={() => onClose?.()} aria-label={t('settings.restartBannerClose')}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
