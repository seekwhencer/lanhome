/**
 * Pure helpers for the Settings page.
 *
 * Two independent concerns:
 *  - System-Settings: form-state <-> /api/settings snapshot mapping.
 *  - User-Settings: user-form <-> PUT /api/me payload mapping.
 *
 * All functions are pure and side-effect free (no DOM, no fetch) so they can be
 * unit-tested with node:test.
 */

export const DEFAULT_FORM_STATE = Object.freeze({
  server: Object.freeze({ port: 3100, debug: true, publicPath: '/' }),
  health: Object.freeze({ enabled: true, intervalSec: 30, timeoutMs: 10000, concurrency: 8 }),
  limits: Object.freeze({ maxDepth: 4, maxEntries: 500, maxUsers: 50 }),
});

const HEX_RE = /^#[0-9a-f]{6}$/i;

function toInt(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number.parseInt(value, 10);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function toIntMin(value, min) {
  const n = toInt(value);
  return n !== null && n >= min ? n : null;
}

function normalizePublicPath(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || !trimmed.startsWith('/')) return null;
  return trimmed;
}

/**
 * Merge a freshly fetched /api/settings snapshot into a previous form state.
 * Snapshot values win for valid keys; missing/invalid values fall back to the
 * fallback (previous state) or to defaults. No mutation of either input.
 */
export function mergeSettingsSnapshot(snapshot = {}, fallback = {}) {
  const serverIn = snapshot?.server ?? {};
  const healthIn = snapshot?.health ?? {};
  const limitsIn = snapshot?.limits ?? {};
  const serverFallback = fallback?.server ?? {};
  const healthFallback = fallback?.health ?? {};
  const limitsFallback = fallback?.limits ?? {};

  return {
    server: {
      port: toIntMin(serverIn.port, 1) ?? toIntMin(serverFallback.port, 1) ?? DEFAULT_FORM_STATE.server.port,
      debug: typeof serverIn.debug === 'boolean'
        ? serverIn.debug
        : (typeof serverFallback.debug === 'boolean' ? serverFallback.debug : DEFAULT_FORM_STATE.server.debug),
      publicPath: normalizePublicPath(serverIn.publicPath) ?? normalizePublicPath(serverFallback.publicPath) ?? DEFAULT_FORM_STATE.server.publicPath,
    },
    health: {
      enabled: typeof healthIn.enabled === 'boolean'
        ? healthIn.enabled
        : (typeof healthFallback.enabled === 'boolean' ? healthFallback.enabled : DEFAULT_FORM_STATE.health.enabled),
      intervalSec: toIntMin(healthIn.intervalSec, 1) ?? toIntMin(healthFallback.intervalSec, 1) ?? DEFAULT_FORM_STATE.health.intervalSec,
      timeoutMs: toIntMin(healthIn.timeoutMs, 1) ?? toIntMin(healthFallback.timeoutMs, 1) ?? DEFAULT_FORM_STATE.health.timeoutMs,
      concurrency: toIntMin(healthIn.concurrency, 1) ?? toIntMin(healthFallback.concurrency, 1) ?? DEFAULT_FORM_STATE.health.concurrency,
    },
    limits: {
      maxDepth: toIntMin(limitsIn.maxDepth, 1) ?? toIntMin(limitsFallback.maxDepth, 1) ?? DEFAULT_FORM_STATE.limits.maxDepth,
      maxEntries: toIntMin(limitsIn.maxEntries, 1) ?? toIntMin(limitsFallback.maxEntries, 1) ?? DEFAULT_FORM_STATE.limits.maxEntries,
      maxUsers: toIntMin(limitsIn.maxUsers, 1) ?? toIntMin(limitsFallback.maxUsers, 1) ?? DEFAULT_FORM_STATE.limits.maxUsers,
    },
  };
}

/**
 * Build the PUT /api/settings payload from the form state.
 * Only runtime-editable, non-env-locked fields are included; paths are never
 * sent (read-only UI, stripped server-side anyway).
 *
 * @param {{ server?: object, health?: object, limits?: object }} formState
 * @param {{ [group: string]: { [key: string]: string } }} envLocked
 *   Snapshot shape: { server: { port: 'SERVER_PORT' }, health: { enabled: 'HEALTH_ENABLED' }, ... }
 */
export function toPutPayload(formState = {}, envLocked = {}) {
  const locked = (group, key) => Boolean(envLocked?.[group]?.[key]);
  const payload = {};

  const server = {};
  const publicPath = normalizePublicPath(formState?.server?.publicPath);
  if (publicPath && !locked('server', 'publicPath')) {
    server.publicPath = publicPath;
  }
  if (Object.keys(server).length > 0) payload.server = server;

  const health = {};
  const healthFromForm = formState?.health ?? {};
  for (const key of ['enabled', 'intervalSec', 'timeoutMs', 'concurrency']) {
    if (locked('health', key)) continue;
    const value = healthFromForm[key];
    if (value === undefined || value === null) continue;
    if (key === 'enabled') {
      if (typeof value === 'boolean') health.enabled = value;
      continue;
    }
    const n = toInt(value);
    if (n !== null && n >= 1) health[key] = n;
  }
  if (Object.keys(health).length > 0) payload.health = health;

  const limits = {};
  const limitsFromForm = formState?.limits ?? {};
  for (const key of ['maxDepth', 'maxEntries', 'maxUsers']) {
    if (locked('limits', key)) continue;
    const value = limitsFromForm[key];
    if (value === undefined || value === null) continue;
    const n = toInt(value);
    if (n !== null && n >= 1) limits[key] = n;
  }
  if (Object.keys(limits).length > 0) payload.limits = limits;

  return payload;
}

/** True for http(s) image-like URLs (http:, https:). */
export function isHttpUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Build the PUT /api/me payload from the user-tab form state.
 * Empty name is omitted (never sent as ''); avatar/backgroundImage may be ''
 * (explicit clear); radius/colors are only included when valid.
 */
export function toMePayload(form = {}) {
  const payload = {};

  if (form.name !== undefined) {
    const name = String(form.name ?? '').trim();
    if (name) payload.name = name.slice(0, 64);
  }

  if (form.avatar !== undefined) {
    payload.avatar = String(form.avatar ?? '').trim();
  }

  if (form.backgroundImage !== undefined) {
    payload.backgroundImage = String(form.backgroundImage ?? '').trim();
  }

  if (form.radius !== undefined) {
    const r = toInt(form.radius);
    if (r !== null && r >= 0 && r <= 30) payload.radius = r;
  }

  if (form.primaryColor !== undefined) {
    const c = String(form.primaryColor ?? '').trim();
    if (HEX_RE.test(c)) payload.primaryColor = c.toLowerCase();
  }

  if (form.secondaryColor !== undefined) {
    const c = String(form.secondaryColor ?? '').trim();
    if (HEX_RE.test(c)) payload.secondaryColor = c.toLowerCase();
  }

  if (form.theme !== undefined) {
    const t = String(form.theme ?? '').trim().toLowerCase();
    if (['light', 'dark', 'auto'].includes(t)) payload.theme = t;
  }

  return payload;
}
