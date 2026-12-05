import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';

export default function Toast({ toast, onDismiss, variant = 'error' }) {
  const { t } = useTranslation();

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => onDismiss?.(toast.id), 6000);
    return () => clearTimeout(timer);
  }, [toast?.id]);

  if (!toast) return null;

  return (
    <div className={`toast toast--${variant}`} role="alert" aria-live={variant === 'success' ? 'polite' : 'assertive'}>
      <span className="toast__message">{toast.message}</span>
      <button
        type="button"
        className="toast__close"
        onClick={() => onDismiss?.(toast.id)}
        aria-label={t('home.toastDismiss')}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
