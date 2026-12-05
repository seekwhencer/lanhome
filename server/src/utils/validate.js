import { randomUUID } from 'node:crypto';

/** UUID-v4-Regex (case-insensitive). */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Hex-Farbe: `#rrggbb`. */
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

const LABEL_MAX = 100;
const LABEL_MIN = 1;
const URL_MAX_LINKS = 2048;
const URL_MAX_IMAGE = 512;
const ICON_MAX = 64;
const NAME_MAX = 64;
const NAME_MIN = 1;
const RADIUS_MIN = 0;
const RADIUS_MAX = 30;

const AVATAR_ICON_MAX = 64;
const AVATAR_URL_MAX = 512;

const DEFAULT_RADIUS = 10;
const DEFAULT_PRIMARY_COLOR = '#3b82f6';
const DEFAULT_SECONDARY_COLOR = '#60a5fa';
const DEFAULT_THEME = 'auto';
const VALID_THEMES = ['light', 'dark', 'auto'];

/** Strukturierter Validierungs-Fehler (ValidationError) mit Liste der Fehler. */
class ValidationError extends Error {
    constructor(errors = [], message) {
        const list = Array.isArray(errors) ? errors : [errors];
        super(message || list.join('; '));
        this.name = 'ValidationError';
        this.status = 400;
        this.code = 'validation_error';
        this.errors = list;
    }
}

function isUuid(value) {
    return typeof value === 'string' && UUID_RE.test(value);
}

function isHttpUrl(value, maxLength) {
    if (typeof value !== 'string' || value.length === 0 || value.length > maxLength) return false;
    if (!/^https?:\/\//i.test(value)) return false;
    try {
        const u = new URL(value);
        return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
        return false;
    }
}

function pushError(errors, message, cap = 50) {
    if (errors.length < cap) errors.push(message);
}

/**
 * Validiert einen Link-Baum (recursive).
 * Akzeptiert unknown-fields (werden erhalten, nicht verändert).
 * @param {unknown} links
 * @param {{ maxDepth?: number, maxEntries?: number }} [limits]
 * @returns {{ valid: boolean, errors: string[] }}
 */
function validateLinks(links, limits = {}) {
    const maxDepth = limits.maxDepth ?? 4;
    const maxEntries = limits.maxEntries ?? 500;
    const errors = [];
    let total = 0;
    let tooManyLogged = false;
    let depthLogged = false;

    if (!Array.isArray(links)) {
        return { valid: false, errors: ['links muss ein Array sein'] };
    }

    const seenIds = new Set();

    const visit = (node, depth, ancestorIds) => {
        if (!node || typeof node !== 'object' || Array.isArray(node)) {
            pushError(errors, `Link #${total}: muss ein Objekt sein`);
            return;
        }
        total++;
        if (total > maxEntries && !tooManyLogged) {
            tooManyLogged = true;
            pushError(errors, `Zu viele Links (Limit: ${maxEntries})`);
        }
        if (depth > maxDepth && !depthLogged) {
            depthLogged = true;
            pushError(errors, `Zu tiefe Links (Limit: ${maxDepth})`);
        }

        const id = node.id;
        if (id !== undefined && id !== null) {
            if (!isUuid(id)) {
                pushError(errors, `Link #${total} (id: ${String(id)}): id muss eine UUID sein`);
            } else {
                if (ancestorIds.has(id)) {
                    pushError(errors, `Link #${total} (id: ${id}): Zirkel — id ist Vorfahre`);
                    return; // keine Rekursion in Zirkel
                }
                if (seenIds.has(id)) {
                    pushError(errors, `Link #${total} (id: ${id}): doppelte id`);
                } else {
                    seenIds.add(id);
                }
            }
        }

        // label (required, 1–100)
        if (typeof node.label !== 'string' || node.label.trim().length === 0) {
            pushError(errors, `Link #${total}: label ist erforderlich (1–${LABEL_MAX} Zeichen)`);
        } else if (node.label.length > LABEL_MAX) {
            pushError(errors, `Link #${total} (${node.label.slice(0, 24)}): label darf ${LABEL_MAX} Zeichen nicht überschreiten`);
        }

        // url (optional, http/https, max 2048)
        if (node.url !== undefined && node.url !== null && node.url !== '') {
            if (!isHttpUrl(node.url, URL_MAX_LINKS)) {
                pushError(errors, `Link #${total}: url muss ein http(s)-URL sein (max ${URL_MAX_LINKS} Zeichen)`);
            }
        }

        // icon (optional, string ≤ 64)
        if (node.icon !== undefined && node.icon !== null) {
            if (typeof node.icon !== 'string' || node.icon.length > ICON_MAX) {
                pushError(errors, `Link #${total}: icon muss ein String (max ${ICON_MAX} Zeichen) sein`);
            }
        }

        // expanded (optional, boolean)
        if (node.expanded !== undefined && typeof node.expanded !== 'boolean') {
            pushError(errors, `Link #${total}: expanded muss ein Boolean sein`);
        }

        // children (optional, array)
        if (node.children !== undefined && node.children !== null) {
            if (!Array.isArray(node.children)) {
                pushError(errors, `Link #${total}: children muss ein Array sein`);
            } else {
                const newAncestors = new Set(ancestorIds);
                if (isUuid(id)) newAncestors.add(id);
                for (const child of node.children) {
                    visit(child, depth + 1, newAncestors);
                }
            }
        }
    };

    for (const child of links) visit(child, 1, new Set());

    return { valid: errors.length === 0, errors };
}

function validateUserSettings(obj, limits = {}) {
    const errors = [];

    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        return { valid: false, errors: ['User-Settings muss ein Objekt sein'] };
    }

    // id (required, UUID)
    if (!isUuid(obj.id)) {
        pushError(errors, 'id muss eine UUID sein (required)');
    }

    // name (required, 1–64)
    if (typeof obj.name !== 'string' || obj.name.trim().length === 0) {
        pushError(errors, 'name ist erforderlich (1–64 Zeichen)');
    } else if (obj.name.length > NAME_MAX) {
        pushError(errors, `name darf ${NAME_MAX} Zeichen nicht überschreiten`);
    }

    // avatar (optional: icon-name ≤ 64 oder http/https URL ≤ 512)
    if (obj.avatar !== undefined && obj.avatar !== null && obj.avatar !== '') {
        if (typeof obj.avatar !== 'string') {
            pushError(errors, 'avatar muss ein String sein');
        } else if (/^https?:/i.test(obj.avatar)) {
            if (!isHttpUrl(obj.avatar, AVATAR_URL_MAX)) {
                pushError(errors, `avatar muss eine http(s)-URL (max ${AVATAR_URL_MAX} Zeichen) sein`);
            }
        } else {
            if (/^(http|https)/i.test(obj.avatar)) {
                pushError(errors, 'avatar-Icon-Name darf nicht mit http/https beginnen');
            } else if (obj.avatar.trim().length === 0 || obj.avatar.length > AVATAR_ICON_MAX) {
                pushError(errors, `avatar-Icon-Name muss zwischen 1 und ${AVATAR_ICON_MAX} Zeichen sein`);
            }
        }
    }

    // backgroundImage (optional, http/https oder leer, max 512)
    if (obj.backgroundImage !== undefined && obj.backgroundImage !== null && obj.backgroundImage !== '') {
        if (typeof obj.backgroundImage !== 'string' || !isHttpUrl(obj.backgroundImage, URL_MAX_IMAGE)) {
            pushError(errors, `backgroundImage muss eine http(s)-URL (max ${URL_MAX_IMAGE} Zeichen) oder leer sein`);
        }
    }

    // radius (optional, int 0–30)
    if (obj.radius !== undefined && obj.radius !== null) {
        if (!Number.isInteger(obj.radius) || obj.radius < RADIUS_MIN || obj.radius > RADIUS_MAX) {
            pushError(errors, `radius muss eine Ganzzahl zwischen ${RADIUS_MIN} und ${RADIUS_MAX} sein`);
        }
    }

    // theme (optional, light|dark|auto)
    if (obj.theme !== undefined && obj.theme !== null) {
        if (typeof obj.theme !== 'string' || !VALID_THEMES.includes(obj.theme)) {
            pushError(errors, `theme muss einer der Werte ${VALID_THEMES.join(', ')} sein`);
        }
    }

    // colors (optional, hex #rrggbb)
    for (const key of ['primaryColor', 'secondaryColor']) {
        const value = obj[key];
        if (value !== undefined && value !== null && value !== '') {
            if (typeof value !== 'string' || !HEX_COLOR_RE.test(value)) {
                pushError(errors, `${key} muss eine Hex-Farbe (#rrggbb) sein`);
            }
        }
    }

    // links (optional, array)
    if (obj.links !== undefined && obj.links !== null) {
        if (!Array.isArray(obj.links)) {
            pushError(errors, 'links muss ein Array sein');
        } else {
            const { valid, errors: linkErrors } = validateLinks(obj.links, limits);
            for (const e of linkErrors) pushError(errors, `links: ${e}`);
            if (!valid && linkErrors.length === 0) pushError(errors, 'links ungültig');
        }
    }

    return { valid: errors.length === 0, errors };
}

function sanitizeLinks(links) {
    if (!Array.isArray(links)) return [];
    const clone = (nodes) => nodes.map((node) => {
        if (!node || typeof node !== 'object') return node;
        const out = { ...node };
        if (out.id === undefined || out.id === null || out.id === '') {
            out.id = randomUUID();
        }
        if (Array.isArray(out.children)) {
            out.children = clone(out.children);
        }
        return out;
    });
    return clone(links);
}

function defaultUserFile({ id, name } = {}) {
    return normalizeUserFile({ id, name });
}

function normalizeUserFile(obj = {}) {
    const input = obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
    const out = {
        id: typeof input.id === 'string' ? input.id : undefined,
        name: typeof input.name === 'string' ? input.name : undefined,
        avatar: input.avatar !== undefined ? input.avatar : '',
        backgroundImage: input.backgroundImage !== undefined ? input.backgroundImage : '',
        radius: input.radius !== undefined ? input.radius : DEFAULT_RADIUS,
        primaryColor: input.primaryColor !== undefined ? input.primaryColor : DEFAULT_PRIMARY_COLOR,
        secondaryColor: input.secondaryColor !== undefined ? input.secondaryColor : DEFAULT_SECONDARY_COLOR,
        theme: input.theme !== undefined ? input.theme : DEFAULT_THEME,
        links: sanitizeLinks(Array.isArray(input.links) ? input.links : [])
    };
    // Unbekannte Felder erhalten
    for (const key of Object.keys(input)) {
        if (!Object.prototype.hasOwnProperty.call(out, key)) out[key] = input[key];
    }
    return out;
}

function assertValidLinks(links, limits = {}) {
    const sanitized = sanitizeLinks(links);
    const { valid, errors } = validateLinks(sanitized, limits);
    if (!valid) throw new ValidationError(errors);
    return sanitized;
}

function assertValidUserFile(obj, limits = {}) {
    const normalized = normalizeUserFile(obj);
    const { valid, errors } = validateUserSettings(normalized, limits);
    if (!valid) throw new ValidationError(errors);
    return normalized;
}

export {
    ValidationError,
    validateLinks,
    validateUserSettings,
    sanitizeLinks,
    normalizeUserFile,
    defaultUserFile,
    assertValidLinks,
    assertValidUserFile,
    isUuid
};
