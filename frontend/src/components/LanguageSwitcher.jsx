import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Globe } from 'lucide-react';

const FALLBACK = [
  { code: 'de', label: 'DE' },
  { code: 'en', label: 'EN' },
];

export default function LanguageSwitcher() {
  const { i18n, t } = useTranslation();
  const current = (i18n.resolvedLanguage || i18n.language || 'en').split('-')[0];
  const [langs, setLangs] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/config/languages.json')
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (cancelled || !json) return;
        const list = Object.entries(json)
          .filter(([, v]) => v && v.active !== false && typeof v === 'object')
          .map(([code, v]) => ({ code, label: String(code).toUpperCase() }));
        if (list.length > 0) setLangs(list);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const items = langs?.length ? langs : FALLBACK;

  return (
    <label className="topnav__lang" title={t('language.label')}>
      <Globe size={16} aria-hidden="true" />
      <select
        className="topnav__lang-select"
        value={current}
        onChange={(e) => i18n.changeLanguage(e.target.value)}
        aria-label={t('language.label')}
      >
        {items.map((l) => (
          <option key={l.code} value={l.code}>
            {l.label}
          </option>
        ))}
      </select>
    </label>
  );
}
