import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight, Shuffle } from 'lucide-react';
import { getMe, updateMe } from '../../api/me.js';
import { applyUserTheme } from '../../services/theme.js';
import { isHttpUrl, toMePayload } from '../../utils/settings.js';
import {
  DICEBEAR_STYLE_NAMES,
  DEFAULT_DICEBEAR_STYLE,
  buildDicebearAvatar,
  isDicebearAvatar,
  parseDicebearAvatar,
} from '../../services/dicebear.js';
import { useDicebearDataUri } from '../../hooks/useDicebearDataUri.js';
import Avatar from './Avatar.jsx';
import ColorField from './ColorField.jsx';

const DICEBEAR_AVATAR_MAX = 64;
const SEED_HISTORY_MAX = 50;

function randomSeed() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function emptyForm(settings) {
  return {
    name: settings?.name ?? '',
    avatar: settings?.avatar ?? '',
    backgroundImage: settings?.backgroundImage ?? '',
    radius: Number.isInteger(settings?.radius) ? settings.radius : 10,
    primaryColor: settings?.primaryColor ?? '#3b82f6',
    secondaryColor: settings?.secondaryColor ?? '#60a5fa',
    theme: ['light', 'dark', 'auto'].includes(settings?.theme) ? settings.theme : 'auto',
  };
}

export default function UserTab({ userId, onToast }) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [me, setMe] = useState(null);
  const [form, setForm] = useState(() => emptyForm(null));
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});
  const seedHistoryRef = useRef({ seeds: [], index: -1 });
  const dicebearRef = parseDicebearAvatar(form.avatar);
  const dicebearPreviewUri = useDicebearDataUri(dicebearRef?.style, dicebearRef?.seed, 128);

  const rememberSeed = useCallback((seed) => {
    const history = seedHistoryRef.current;
    if (history.seeds[history.index] === seed) return;
    history.seeds = [...history.seeds.slice(0, history.index + 1), seed].slice(-SEED_HISTORY_MAX);
    history.index = history.seeds.length - 1;
  }, []);

  useEffect(() => {
    if (!userId) {
      setLoading(false);
      setError(t('errors.loadMe'));
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    getMe(userId)
      .then((data) => {
        if (cancelled) return;
        if (data) {
          const settings = data?.settings ?? null;
          setMe(data);
          setForm(emptyForm(settings));
          const existing = parseDicebearAvatar(settings?.avatar);
          if (existing) rememberSeed(existing.seed);
          setErrors({});
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || t('errors.loadMe'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [userId, t, rememberSeed]);

  const setField = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  const setAvatarSeed = (seed) => {
    const style = parseDicebearAvatar(form.avatar)?.style ?? DEFAULT_DICEBEAR_STYLE;
    setField('avatar', buildDicebearAvatar(style, seed));
    rememberSeed(seed);
  };

  const shuffleAvatar = () => {
    setAvatarSeed(randomSeed());
  };

  const stepAvatarSeed = (delta) => {
    const history = seedHistoryRef.current;
    if (history.seeds.length === 0) return;
    const next = history.index + delta;
    if (next < 0 || next >= history.seeds.length) return;
    history.index = next;
    const seed = history.seeds[next];
    const style = parseDicebearAvatar(form.avatar)?.style ?? DEFAULT_DICEBEAR_STYLE;
    setField('avatar', buildDicebearAvatar(style, seed));
  };

  const seedHistoryIndex = seedHistoryRef.current.index;
  const seedHistoryLength = seedHistoryRef.current.seeds.length;

  const validate = () => {
    const next = {};
    const name = String(form.name ?? '').trim();
    if (!name) next.name = t('settings.userNameRequired');
    else if (name.length > 64) next.name = t('settings.userNameTooLong');

    if (form.avatar.trim().length > DICEBEAR_AVATAR_MAX) {
      next.avatar = t('settings.avatarDicebearTooLong');
    }
    if (typeof form.avatar === 'string' && form.avatar.trim().length > 512) {
      next.avatar = t('settings.avatarTooLong');
    }

    const bg = String(form.backgroundImage ?? '').trim();
    if (bg) {
      if (bg.length > 512) next.backgroundImage = t('settings.backgroundImageTooLong');
      else if (!isHttpUrl(bg)) next.backgroundImage = t('settings.backgroundImageInvalid');
    }

    if (!/^#[0-9a-f]{6}$/i.test(form.primaryColor ?? '')) next.primaryColor = t('settings.invalidHex');
    if (!/^#[0-9a-f]{6}$/i.test(form.secondaryColor ?? '')) next.secondaryColor = t('settings.invalidHex');

    if (form.radius === '' || form.radius === null || form.radius === undefined) {
      next.radius = t('settings.radiusInvalid');
    } else {
      const r = Number(form.radius);
      if (!Number.isInteger(r) || r < 0 || r > 30) next.radius = t('settings.radiusInvalid');
    }

    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const onSave = async () => {
    if (saving) return;
    if (!validate()) return;
    setSaving(true);
    try {
      const payload = toMePayload(form);
      const res = await updateMe(payload, userId);
      const saved = res?.settings ?? payload;
      applyUserTheme(saved);
      setMe((current) => current ? { ...current, settings: saved, links: res?.links ?? current.links } : current);
      setForm(emptyForm(saved));
      const savedSeed = parseDicebearAvatar(saved?.avatar)?.seed;
      if (savedSeed) rememberSeed(savedSeed);
      setErrors({});
      onToast?.(t('settings.saved'), 'success');
    } catch (err) {
      setErrors((current) => ({ ...current, save: err?.message || t('errors.unknown') }));
      onToast?.(err?.message || t('errors.unknown'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const onCancel = () => {
    setForm(emptyForm(me?.settings));
    setErrors({});
    if (me?.settings) applyUserTheme(me.settings);
  };

  return (
    <section className="settings-section" aria-label={t('settings.user')}>
      {loading ? <p className="settings-hint">{t('settings.loading')}</p> : null}
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      {!loading && !error ? (
        <>
          <div className="settings-user-summary">
            <Avatar avatar={form.avatar} name={form.name} size={56} />
            <div className="settings-user-summary__meta">
              <span className="settings-user-summary__name">{form.name || '—'}</span>
              {me?.isAdmin ? <span className="badge badge--admin">{t('picker.adminBadge')}</span> : null}
            </div>
          </div>

          <div className="settings-grid">
            <div className="settings-grid__item settings-grid__item--wide">
              <label className="form-field" htmlFor="user-name">
                <span className="form-field__label">{t('settings.name')}</span>
                <input
                  id="user-name"
                  type="text"
                  className="form-control"
                  value={form.name}
                  maxLength={64}
                  placeholder={t('settings.namePlaceholder')}
                  onChange={(event) => setField('name', event.target.value)}
                  aria-invalid={errors.name ? true : undefined}
                />
                {errors.name ? <span className="form-error--inline" role="alert">{errors.name}</span> : null}
              </label>
            </div>

            <div className="settings-grid__item settings-grid__item--wide">
              <div className="settings-dicebear">
                <label className="form-field" htmlFor="user-avatar-style">
                  <span className="form-field__label">{t('settings.avatarDicebearStyle')}</span>
                  <select
                    id="user-avatar-style"
                    className="form-control"
                    value={dicebearRef?.style ?? DEFAULT_DICEBEAR_STYLE}
                    onChange={(event) => {
                      const seed = dicebearRef?.seed ?? randomSeed();
                      setField('avatar', buildDicebearAvatar(event.target.value, seed));
                      rememberSeed(seed);
                    }}
                  >
                    {DICEBEAR_STYLE_NAMES.map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                </label>
                <div className="settings-dicebear__actions">
                  <button
                    type="button"
                    className="btn btn--ghost btn--icon"
                    onClick={() => stepAvatarSeed(-1)}
                    disabled={seedHistoryLength === 0 || seedHistoryIndex <= 0}
                    aria-label={t('settings.avatarSeedPrev')}
                    title={t('settings.avatarSeedPrev')}
                  >
                    <ChevronLeft size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--icon"
                    onClick={() => stepAvatarSeed(1)}
                    disabled={seedHistoryLength === 0 || seedHistoryIndex >= seedHistoryLength - 1}
                    aria-label={t('settings.avatarSeedNext')}
                    title={t('settings.avatarSeedNext')}
                  >
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--icon"
                    onClick={shuffleAvatar}
                    aria-label={t('settings.avatarShuffle')}
                    title={t('settings.avatarShuffle')}
                  >
                    <Shuffle size={16} aria-hidden="true" />
                  </button>
                </div>
                <span className="settings-dicebear__preview" aria-hidden="true">
                  {dicebearPreviewUri ? <img src={dicebearPreviewUri} alt="" /> : null}
                </span>
              </div>
              {errors.avatar ? <span className="form-error--inline" role="alert">{errors.avatar}</span> : null}
            </div>

            <div className="settings-grid__item settings-grid__item--wide">
              <label className="form-field" htmlFor="user-bg">
                <span className="form-field__label">{t('settings.backgroundImage')}</span>
                <input
                  id="user-bg"
                  type="url"
                  className="form-control"
                  value={form.backgroundImage}
                  maxLength={512}
                  placeholder="https://example.com/bg.jpg"
                  onChange={(event) => setField('backgroundImage', event.target.value.trim())}
                  aria-invalid={errors.backgroundImage ? true : undefined}
                  aria-describedby="user-bg-hint"
                />
                <span id="user-bg-hint" className="form-field__hint">{t('settings.backgroundImageHint')}</span>
                {errors.backgroundImage ? <span className="form-error--inline" role="alert">{errors.backgroundImage}</span> : null}
              </label>
              <div className="settings-preview">
                {isHttpUrl(form.backgroundImage) ? (
                  <img src={form.backgroundImage} alt={t('settings.backgroundPreview')} referrerPolicy="no-referrer" />
                ) : (
                  <span className="settings-preview__empty">{t('settings.backgroundPreviewEmpty')}</span>
                )}
              </div>
              {form.backgroundImage ? (
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => setField('backgroundImage', '')}>
                  {t('settings.clearBackground')}
                </button>
              ) : null}
            </div>

            <div className="settings-grid__item settings-grid__item--wide">
              <label className="form-field" htmlFor="user-radius">
                <span className="form-field__label">
                  {t('settings.radius')} <span className="settings-radius__value">{form.radius}px</span>
                </span>
                <input
                  id="user-radius"
                  type="range"
                  className="settings-slider"
                  min={0}
                  max={30}
                  step={1}
                  value={typeof form.radius === 'number' ? form.radius : Number(form.radius ?? 10)}
                  onChange={(event) => setField('radius', Number(event.target.value))}
                  aria-invalid={errors.radius ? true : undefined}
                />
                {errors.radius ? <span className="form-error--inline" role="alert">{errors.radius}</span> : null}
              </label>
            </div>

            <ColorField
              id="user-primary"
              label={t('settings.primaryColor')}
              value={form.primaryColor}
              onChange={(value) => setField('primaryColor', value)}
              error={errors.primaryColor}
            />
            <ColorField
              id="user-secondary"
              label={t('settings.secondaryColor')}
              value={form.secondaryColor}
              onChange={(value) => setField('secondaryColor', value)}
              error={errors.secondaryColor}
            />

            <div className="settings-grid__item settings-grid__item--wide">
              <label className="form-field" htmlFor="user-theme">
                <span className="form-field__label">{t('settings.theme')}</span>
                <select
                  id="user-theme"
                  className="form-control"
                  value={form.theme}
                  onChange={(event) => setField('theme', event.target.value)}
                >
                  <option value="auto">{t('settings.themeAuto')}</option>
                  <option value="light">{t('settings.themeLight')}</option>
                  <option value="dark">{t('settings.themeDark')}</option>
                </select>
                <span className="form-field__hint">{t('settings.themeHint')}</span>
              </label>
            </div>
          </div>

          {errors.save ? <p className="form-error" role="alert">{errors.save}</p> : null}

          <div className="settings-footer">
            <button type="button" className="btn" onClick={onCancel} disabled={saving}>{t('settings.cancel')}</button>
            <button type="button" className="btn btn--primary" onClick={onSave} disabled={saving}>
              {saving ? t('settings.saving') : t('settings.save')}
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}
