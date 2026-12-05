import { useTranslation } from 'react-i18next';
import { Lock } from 'lucide-react';
import SourceBadge from './SourceBadge.jsx';

const ROWS = [
  { key: 'configFile', labelKey: 'settings.pathsConfig' },
  { key: 'usersFile', labelKey: 'settings.pathsUsers' },
  { key: 'userFolder', labelKey: 'settings.pathsFolder' },
];

export default function PathsTab({ snapshot }) {
  const { t } = useTranslation();
  const paths = snapshot?.paths ?? {};

  return (
    <section className="settings-section" aria-label={t('settings.paths')}>
      <p className="settings-hint">{t('settings.pathsHint')}</p>
      <div className="settings-rows">
        {ROWS.map(({ key, labelKey }) => {
          const entry = paths?.[key] ?? {};
          return (
            <div className="settings-row settings-row--paths" key={key}>
              <div className="settings-row__label">
                <span>{t(labelKey)}</span>
                <SourceBadge source={entry?.source} />
                <span className="badge badge--locked" title={t('settings.pathsTooltip')}>
                  <Lock size={12} aria-hidden="true" />
                  <span>{t('settings.lockedBadge')}</span>
                </span>
              </div>
              <div className="settings-row__control">
                <span className="settings-path" title={entry?.value ?? ''}>
                  {entry?.value ?? '—'}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
