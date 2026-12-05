import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getSettings, updateSettings } from '../../api/settings.js';
import {
  mergeSettingsSnapshot,
  toPutPayload,
} from '../../utils/settings.js';
import EnvLockBadge from './EnvLockBadge.jsx';
import RestartBadge from './RestartBadge.jsx';
import RestartBanner from './RestartBanner.jsx';

function lockedIn(envLocked, group, key) {
  return envLocked?.[group]?.[key] ?? null;
}

export default function SystemTab({ snapshot, onToast, onSnapshot }) {
  const { t } = useTranslation();
  const envLocked = snapshot?.envLocked ?? {};

  const [form, setForm] = useState(() => mergeSettingsSnapshot(snapshot ?? {}));
  const [saving, setSaving] = useState(false);
  const [restartRequired, setRestartRequired] = useState([]);

  if (snapshot === null) {
    return <div className="settings-section"><p className="settings-hint">{t('settings.loading')}</p></div>;
  }

  const setField = (group, key, value) => {
    setForm((current) => ({
      ...current,
      [group]: { ...current[group], [key]: value },
    }));
  };

  const onSave = async () => {
    if (saving) return;
    const payload = toPutPayload(form, envLocked);
    const error = validateForm(t, form);
    if (error) {
      onToast?.(error, 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await updateSettings(payload);
      const applied = Array.isArray(res?.applied) ? res.applied : [];
      const restart = Array.isArray(res?.restartRequired) ? res.restartRequired : [];
      setRestartRequired(restart);
      if (restart.length > 0) {
        onToast?.(t('settings.restartRequired').replace('{fields}', restart.join(', ')), 'info');
      } else if (applied.length > 0) {
        onToast?.(`${t('settings.saved')} (${applied.join(', ')})`, 'success');
      } else {
        onToast?.(t('settings.noChanges'), 'info');
      }
      const fresh = await getSettings();
      onSnapshot?.(fresh);
      setForm(mergeSettingsSnapshot(fresh ?? {}, form));
    } catch (err) {
      onToast?.(err?.message || t('errors.unknown'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const onCancel = () => {
    setForm(mergeSettingsSnapshot(snapshot ?? {}));
    setRestartRequired([]);
  };

  const lockedA = (group, key) => lockedIn(envLocked, group, key);
  const publicPathLocked = lockedA('server', 'publicPath');
  const portLocked = lockedA('server', 'port');
  const debugLocked = lockedA('server', 'debug');
  const enabledLocked = lockedA('health', 'enabled');
  const intervalLocked = lockedA('health', 'intervalSec');
  const timeoutLocked = lockedA('health', 'timeoutMs');
  const concurrencyLocked = lockedA('health', 'concurrency');

  return (
    <section className="settings-section" aria-label={t('settings.system')}>
      <h2 className="settings-section__title">{t('settings.server')}</h2>
      <div className="settings-rows">
        <div className="settings-row">
          <div className="settings-row__label">
            <span>{t('settings.serverPort')}</span>
            {portLocked ? <EnvLockBadge env={portLocked} label={portLocked} title={t('settings.envLockedTooltip').replace('{env}', portLocked)} /> : null}
            <RestartBadge label={t('settings.restartBadge')} title={t('settings.restartBadgeTooltip')} />
          </div>
          <div className="settings-row__control">
            <input
              type="number"
              className="form-control settings-num"
              value={form.server.port}
              min={1}
              max={65535}
              disabled={!!portLocked}
              aria-label={t('settings.serverPort')}
              onChange={(event) => setField('server', 'port', parseNumeric(event.target.value))}
            />
          </div>
        </div>
        <div className="settings-row">
          <div className="settings-row__label">
            <span>{t('settings.serverDebug')}</span>
            {debugLocked ? <EnvLockBadge env={debugLocked} label={debugLocked} title={t('settings.envLockedTooltip').replace('{env}', debugLocked)} /> : null}
          </div>
          <div className="settings-row__control">
            <label className="form-check">
              <input
                type="checkbox"
                checked={!!form.server.debug}
                disabled={!!debugLocked}
                aria-label={t('settings.serverDebug')}
                onChange={(event) => setField('server', 'debug', event.target.checked)}
              />
              <span>{form.server.debug ? t('settings.on') : t('settings.off')}</span>
            </label>
          </div>
        </div>
        <div className="settings-row">
          <div className="settings-row__label">
            <span>{t('settings.serverPublicPath')}</span>
            {publicPathLocked ? <EnvLockBadge env={publicPathLocked} label={publicPathLocked} title={t('settings.envLockedTooltip').replace('{env}', publicPathLocked)} /> : null}
            <RestartBadge label={t('settings.restartBadge')} title={t('settings.restartBadgeTooltip')} />
          </div>
          <div className="settings-row__control">
            <input
              type="text"
              className="form-control"
              value={form.server.publicPath}
              disabled={!!publicPathLocked}
              placeholder="/"
              aria-label={t('settings.serverPublicPath')}
              onChange={(event) => setField('server', 'publicPath', event.target.value)}
            />
          </div>
        </div>
      </div>

      <h2 className="settings-section__title">{t('settings.health')}</h2>
      <div className="settings-rows">
        <div className="settings-row">
          <div className="settings-row__label">
            <span>{t('settings.healthEnabled')}</span>
            {enabledLocked ? <EnvLockBadge env={enabledLocked} label={enabledLocked} title={t('settings.envLockedTooltip').replace('{env}', enabledLocked)} /> : null}
          </div>
          <div className="settings-row__control">
            <label className="form-check">
              <input
                type="checkbox"
                checked={!!form.health.enabled}
                disabled={!!enabledLocked}
                aria-label={t('settings.healthEnabled')}
                onChange={(event) => setField('health', 'enabled', event.target.checked)}
              />
              <span>{form.health.enabled ? t('settings.on') : t('settings.off')}</span>
            </label>
          </div>
        </div>
        <div className="settings-row">
          <div className="settings-row__label">
            <span>{t('settings.healthIntervalSec')}</span>
            {intervalLocked ? <EnvLockBadge env={intervalLocked} label={intervalLocked} title={t('settings.envLockedTooltip').replace('{env}', intervalLocked)} /> : null}
          </div>
          <div className="settings-row__control">
            <input
              type="number"
              className="form-control settings-num"
              value={form.health.intervalSec}
              min={1}
              disabled={!!intervalLocked}
              aria-label={t('settings.healthIntervalSec')}
              onChange={(event) => setField('health', 'intervalSec', parseNumeric(event.target.value))}
            />
          </div>
        </div>
        <div className="settings-row">
          <div className="settings-row__label">
            <span>{t('settings.healthTimeoutMs')}</span>
            {timeoutLocked ? <EnvLockBadge env={timeoutLocked} label={timeoutLocked} title={t('settings.envLockedTooltip').replace('{env}', timeoutLocked)} /> : null}
          </div>
          <div className="settings-row__control">
            <input
              type="number"
              className="form-control settings-num"
              value={form.health.timeoutMs}
              min={1}
              disabled={!!timeoutLocked}
              aria-label={t('settings.healthTimeoutMs')}
              onChange={(event) => setField('health', 'timeoutMs', parseNumeric(event.target.value))}
            />
          </div>
        </div>
        <div className="settings-row">
          <div className="settings-row__label">
            <span>{t('settings.healthConcurrency')}</span>
            {concurrencyLocked ? <EnvLockBadge env={concurrencyLocked} label={concurrencyLocked} title={t('settings.envLockedTooltip').replace('{env}', concurrencyLocked)} /> : null}
          </div>
          <div className="settings-row__control">
            <input
              type="number"
              className="form-control settings-num"
              value={form.health.concurrency}
              min={1}
              max={64}
              disabled={!!concurrencyLocked}
              aria-label={t('settings.healthConcurrency')}
              onChange={(event) => setField('health', 'concurrency', parseNumeric(event.target.value))}
            />
          </div>
        </div>
      </div>

      <h2 className="settings-section__title">{t('settings.limits')}</h2>
      <div className="settings-rows">
        <div className="settings-row">
          <div className="settings-row__label"><span>{t('settings.maxDepth')}</span></div>
          <div className="settings-row__control">
            <input
              type="number"
              className="form-control settings-num"
              value={form.limits.maxDepth}
              min={1}
              max={20}
              aria-label={t('settings.maxDepth')}
              onChange={(event) => setField('limits', 'maxDepth', parseNumeric(event.target.value))}
            />
          </div>
        </div>
        <div className="settings-row">
          <div className="settings-row__label"><span>{t('settings.maxEntries')}</span></div>
          <div className="settings-row__control">
            <input
              type="number"
              className="form-control settings-num"
              value={form.limits.maxEntries}
              min={1}
              max={10000}
              aria-label={t('settings.maxEntries')}
              onChange={(event) => setField('limits', 'maxEntries', parseNumeric(event.target.value))}
            />
          </div>
        </div>
        <div className="settings-row">
          <div className="settings-row__label"><span>{t('settings.maxUsers')}</span></div>
          <div className="settings-row__control">
            <input
              type="number"
              className="form-control settings-num"
              value={form.limits.maxUsers}
              min={1}
              max={500}
              aria-label={t('settings.maxUsers')}
              onChange={(event) => setField('limits', 'maxUsers', parseNumeric(event.target.value))}
            />
          </div>
        </div>
      </div>

      {restartRequired.length > 0 ? (
        <RestartBanner fields={restartRequired} onClose={() => setRestartRequired([])} />
      ) : null}

      <div className="settings-footer">
        <button type="button" className="btn" onClick={onCancel} disabled={saving}>
          {t('settings.cancel')}
        </button>
        <button type="button" className="btn btn--primary" onClick={onSave} disabled={saving}>
          {saving ? t('settings.saving') : t('settings.save')}
        </button>
      </div>
    </section>
  );
}

function parseNumeric(raw) {
  if (raw === '' || raw === null || raw === undefined) return '';
  const n = Number(raw);
  return Number.isFinite(n) ? n : '';
}

function validateForm(t, form) {
  if (!form?.server?.publicPath?.trim()?.startsWith('/') && form?.server?.publicPath?.length > 0) {
    return t('settings.publicPathInvalid');
  }
  return null;
}
