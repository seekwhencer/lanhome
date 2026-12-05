import { readFileSync, existsSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, isAbsolute } from "node:path";
import { EventEmitter } from 'node:events';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Projekt-Root: das Verzeichnis, das `server/` und `frontend/` enthält.
 */
const PROJECT_ROOT = resolve(__dirname, '..', '..');

/**
 * Param-Tabelle: jede Gruppe mit Env-Override, Typ und Default.
 * Reihenfolge bestimmt die Reihenfolge in der UI.
 */
const PARAMS = {
    server: {
        port: { env: 'SERVER_PORT', type: 'integer', default: 3100 },
        debug: { env: 'SERVER_DEBUG', type: 'boolean', default: true },
        publicPath: { env: undefined, type: 'string', default: '/' }
    },
    health: {
        enabled: { env: 'HEALTH_ENABLED', type: 'boolean', default: true },
        intervalSec: { env: 'HEALTH_INTERVAL_SEC', type: 'integer', default: 30 },
        timeoutMs: { env: 'HEALTH_TIMEOUT_MS', type: 'integer', default: 10000 },
        concurrency: { env: 'HEALTH_CONCURRENCY', type: 'integer', default: 8 }
    },
    limits: {
        maxDepth: { env: undefined, type: 'integer', default: 4 },
        maxEntries: { env: undefined, type: 'integer', default: 500 },
        maxUsers: { env: undefined, type: 'integer', default: 50 }
    },
    paths: {
        configFile: { env: 'HOME_CONFIG_PATH', type: 'string', default: 'data/config.json' },
        usersFile: { env: 'HOME_USERS_PATH', type: 'string', default: 'data/users.json' },
        userFolder: { env: 'HOME_USER_FOLDER', type: 'string', default: 'data' }
    }
};

const DEFAULT_SETTINGS = {
    server: { port: 3100, debug: true, publicPath: '/' },
    health: { enabled: true, intervalSec: 30, timeoutMs: 10000, concurrency: 8 },
    limits: { maxDepth: 4, maxEntries: 500, maxUsers: 50 },
    paths: {
        configFile: 'data/config.json',
        usersFile: 'data/users.json',
        userFolder: 'data'
    }
};

/** Keys, die einen Neustart erfordern. */
const RESTART_KEYS = ['server.port', 'server.publicPath'];

/** Status-Code für ungültige Settings. */
function invalidSettingsError(errors) {
    const err = new Error(errors.join('; '));
    err.status = 400;
    err.code = 'invalid_settings';
    return err;
}

/**
 * System-Settings Config-Modul.
 * Erbt von EventEmitter: `updateSettings()` feuert ein `change`-Event
 * (`{ changed: [...] }`).
 *
 * Load-Reihenfolge: Env > config.json > Defaults.
 * Pfade werden relativ zum Projekt-Root absolut aufgelöst.
 * Pfade sind immer read-only (UI) und nie per Patch änderbar.
 */
class Config extends EventEmitter {
    /**
     * @param {Record<string, string | undefined>} [env]
     * @param {import('./Logger.js').Logger} [logger]
     */
    constructor(env = process.env, logger) {
        super();
        this.env = env;
        this.label = '[Config]';
        this.logger = logger || { log: () => {}, error: () => {} };
        this.projectRoot = PROJECT_ROOT;
        this.envLocked = { server: {}, health: {}, limits: {}, paths: {} };

        // Pfad der Config-Datei: Env > Default (kanonische Quelle, nicht aus der Datei selbst).
        const rawConfigFile = this.resolvePath('configFile');
        this.configFileLocation = resolvePathValue(this.projectRoot, rawConfigFile);

        // Config-Datei laden (defensiv: fehlende/kaputte Datei → null).
        this.fileContent = this.loadConfigFile();

        // Resolve aller Parameter (Env > config.json > Default).
        this.server = this.resolveGroup(PARAMS.server, this.fileContent?.server, 'server');
        this.health = this.resolveGroup(PARAMS.health, this.fileContent?.health, 'health');
        this.limits = this.resolveGroup(PARAMS.limits, this.fileContent?.limits, 'limits');
        this.rawPaths = this.resolvePaths();

        // Auflösen der Pfade relativ zum Projekt-Root.
        this.pathSources = this.resolvePathSources();
        this.resolvedPaths = {
            configFile: resolvePathValue(this.projectRoot, this.rawPaths.configFile),
            usersFile: resolvePathValue(this.projectRoot, this.rawPaths.usersFile),
            userFolder: resolvePathValue(this.projectRoot, this.rawPaths.userFolder)
        };
    }

    /**
     * Liest die config.json defensiv.
     * @returns {Record<string, unknown> | null}
     */
    loadConfigFile() {
        if (!existsSync(this.configFileLocation)) return null;
        try {
            const parsed = JSON.parse(readFileSync(this.configFileLocation, 'utf8'));
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
        } catch (err) {
            this.logger.error(this.label, 'config.json konnte nicht gelesen/parstiert werden', { error: err.message });
            return null;
        }
    }

    /**
     * Ermittelt den rohen Pfad für einen Config-Schlüssel.
     * Erwartet, dass dieser key bereits zur verfügbaren Basis (envLocked) ist.
     * @param {string} key
     * @returns {string}
     */
    resolvePath(key) {
        const spec = PARAMS.paths[key];
        const fromEnv = spec.env ? this.parseEnvValue(this.env[spec.env], spec.type) : undefined;
        if (fromEnv !== undefined) {
            this.envLocked.paths[key] = spec.env;
            return fromEnv;
        }
        return spec.default;
    }

    /**
     * Parst einen Env-Wert gemäß Typ. Liefert undefined, wenn leer/ungültig.
     * @param {unknown} raw
     * @param {string} type
     * @returns {unknown}
     */
    parseEnvValue(raw, type) {
        if (raw === undefined || raw === null || raw === '') return undefined;
        switch (type) {
            case 'boolean':
                return raw === 'true' || raw === '1';
            case 'integer': {
                const n = parseInt(raw, 10);
                return Number.isNaN(n) ? undefined : n;
            }
            case 'number': {
                const n = parseFloat(raw);
                return Number.isNaN(n) ? undefined : n;
            }
            default:
                return String(raw);
        }
    }

    /**
     * Ermittelt eine Parameter-Gruppe: Env > config.json > Default.
     * @param {Record<string, {env?: string, type: string, default: unknown}>} params
     * @param {Record<string, unknown> | undefined} loadedGroup
     * @param {string} group
     * @returns {Record<string, unknown>}
     */
    resolveGroup(params, loadedGroup, group) {
        const out = {};
        for (const [key, spec] of Object.entries(params)) {
            const fromEnv = spec.env ? this.parseEnvValue(this.env[spec.env], spec.type) : undefined;
            if (fromEnv !== undefined) {
                this.envLocked[group][key] = spec.env;
            }
            const fromFile = loadedGroup?.[key];
            out[key] = fromEnv !== undefined ? fromEnv
                : fromFile !== undefined ? fromFile
                    : spec.default;
        }
        return out;
    }

    /**
     * Löst die Pfade auf (Env > config.json > Default), relativ zum Projekt-Root.
     * @returns {{configFile: string, usersFile: string, userFolder: string}}
     */
    resolvePaths() {
        const filePaths = this.fileContent?.paths;
        const out = {};
        for (const key of Object.keys(PARAMS.paths)) {
            // paths.configFile kommt aus der Datei NICHT (Selbstreferenz): Env > Default.
            if (key === 'configFile') {
                out[key] = this.resolvePath(key);
                continue;
            }
            const spec = PARAMS.paths[key];
            const fromEnv = spec.env ? this.parseEnvValue(this.env[spec.env], spec.type) : undefined;
            if (fromEnv !== undefined) {
                this.envLocked.paths[key] = spec.env;
                out[key] = fromEnv;
                continue;
            }
            const fromFile = filePaths?.[key];
            out[key] = fromFile !== undefined ? fromFile : spec.default;
        }
        return out;
    }

    /**
     * Quelle pro Pfad: 'env' | 'config' | 'default'.
     * @returns {{configFile: string, usersFile: string, userFolder: string}}
     */
    resolvePathSources() {
        const filePaths = this.fileContent?.paths;
        const out = {};
        for (const key of Object.keys(PARAMS.paths)) {
            const spec = PARAMS.paths[key];
            const fromEnv = spec.env ? this.parseEnvValue(this.env[spec.env], spec.type) : undefined;
            if (fromEnv !== undefined) {
                out[key] = 'env';
                continue;
            }
            if (key !== 'configFile' && filePaths?.[key] !== undefined) {
                out[key] = 'config';
                continue;
            }
            out[key] = 'default';
        }
        return out;
    }

    /**
     * Gibt die aktuellen Settings zurück (absolut aufgelöste Pfade + Quelle-Badges).
     * Wirft, wenn die Settings ungültig sind.
     * @returns {{server: Record<string, unknown>, health: Record<string, unknown>, limits: Record<string, unknown>, paths: Record<string, {value: string, source: string}>, envLocked: Record<string, Record<string, string>>}}
     */
    getSettings() {
        const s = this.buildSnapshot();
        const errors = this.validateSettings(s);
        if (errors.length > 0) throw invalidSettingsError(errors);
        return s;
    }

    /**
     * Baut das Settings-Snapshot (ohne Validierung).
     * @returns {Record<string, unknown>}
     */
    buildSnapshot() {
        return {
            server: { ...this.server },
            health: { ...this.health },
            limits: { ...this.limits },
            paths: {
                configFile: { value: this.resolvedPaths.configFile, source: this.pathSources.configFile },
                usersFile: { value: this.resolvedPaths.usersFile, source: this.pathSources.usersFile },
                userFolder: { value: this.resolvedPaths.userFolder, source: this.pathSources.userFolder }
            },
            envLocked: {
                server: { ...this.envLocked.server },
                health: { ...this.envLocked.health },
                limits: { ...this.envLocked.limits },
                paths: { ...this.envLocked.paths }
            }
        };
    }

    /**
     * Validiert ein Settings-Snapshot.
     * @param {Record<string, unknown>} s
     * @returns {string[]} Fehlerliste (leer = gültig)
     */
    validateSettings(s) {
        const errors = [];
        const server = s.server || {};
        const health = s.health || {};
        const limits = s.limits || {};
        const paths = s.paths || {};

        if (!Number.isInteger(server.port) || server.port < 1 || server.port > 65535)
            errors.push('server.port muss eine Ganzzahl zwischen 1 und 65535 sein');
        if (typeof server.debug !== 'boolean')
            errors.push('server.debug muss ein Boolean sein');
        if (typeof server.publicPath !== 'string' || server.publicPath.trim() === '' || !server.publicPath.startsWith('/'))
            errors.push('server.publicPath muss ein String sein, der mit "/" beginnt');

        if (typeof health.enabled !== 'boolean')
            errors.push('health.enabled muss ein Boolean sein');
        if (!Number.isInteger(health.intervalSec) || health.intervalSec < 1)
            errors.push('health.intervalSec muss eine Ganzzahl >= 1 sein');
        if (!Number.isInteger(health.timeoutMs) || health.timeoutMs < 1)
            errors.push('health.timeoutMs muss eine Ganzzahl >= 1 sein');
        if (!Number.isInteger(health.concurrency) || health.concurrency < 1 || health.concurrency > 64)
            errors.push('health.concurrency muss eine Ganzzahl zwischen 1 und 64 sein');

        if (!Number.isInteger(limits.maxDepth) || limits.maxDepth < 1 || limits.maxDepth > 20)
            errors.push('limits.maxDepth muss eine Ganzzahl zwischen 1 und 20 sein');
        if (!Number.isInteger(limits.maxEntries) || limits.maxEntries < 1 || limits.maxEntries > 10000)
            errors.push('limits.maxEntries muss eine Ganzzahl zwischen 1 und 10000 sein');
        if (!Number.isInteger(limits.maxUsers) || limits.maxUsers < 1 || limits.maxUsers > 500)
            errors.push('limits.maxUsers muss eine Ganzzahl zwischen 1 und 500 sein');

        for (const key of Object.keys(PARAMS.paths)) {
            const value = paths[key]?.value ?? paths[key];
            if (typeof value !== 'string' || value.trim() === '')
                errors.push(`paths.${key} muss ein nicht-leerer String sein`);
        }

        return errors;
    }

    /**
     * Entfernt Env-gelockte Keys aus einem Patch-Objekt (Env hat immer Vorrang).
     * @param {Record<string, unknown> | undefined} obj
     * @param {string} group
     * @returns {Record<string, unknown>}
     */
    stripEnvLocked(obj, group) {
        if (!obj || typeof obj !== 'object') return {};
        const locked = this.envLocked[group] || {};
        const out = {};
        for (const [k, v] of Object.entries(obj)) {
            if (Object.prototype.hasOwnProperty.call(locked, k)) continue;
            out[k] = v;
        }
        return out;
    }

    /**
     * Wendet einen Partial-Patch an: strip env-locked + strip Pfade (UI read-only)
     * → merge → validate → persist → emit change → { applied, restartRequired }.
     * @param {Record<string, unknown>} patch
     * @returns {{ applied: string[], restartRequired: string[] }}
     */
    updateSettings(patch = {}) {
        const current = this.getSettings();

        const p = { ...patch };
        // Pfade immer verwerfen (read-only in der UI).
        delete p.paths;
        delete p.envLocked;

        p.server = this.stripEnvLocked(patch.server, 'server');
        p.health = this.stripEnvLocked(patch.health, 'health');
        p.limits = this.stripEnvLocked(patch.limits, 'limits');

        const next = {
            server: { ...current.server, ...(p.server || {}) },
            health: { ...current.health, ...(p.health || {}) },
            limits: { ...current.limits, ...(p.limits || {}) },
            paths: current.paths, // unverändert — Pfade kommen nie aus dem UI-Patch
            envLocked: current.envLocked
        };

        const errors = this.validateSettings(next);
        if (errors.length > 0) throw invalidSettingsError(errors);

        // Leaf-Vergleich für geaenderte Keys.
        const changed = [];
        for (const group of ['server', 'health', 'limits']) {
            for (const key of Object.keys(next[group])) {
                if (JSON.stringify(current[group][key]) !== JSON.stringify(next[group][key])) {
                    changed.push(`${group}.${key}`);
                }
            }
        }

        this.server = { ...next.server };
        this.health = { ...next.health };
        this.limits = { ...next.limits };

        this.persist();

        this.emit('change', { changed });

        const applied = changed.filter((k) => !RESTART_KEYS.includes(k));
        const restartRequired = changed.filter((k) => RESTART_KEYS.includes(k));
        return { applied, restartRequired };
    }

    /**
     * Persistiert die Settings atomar nach paths.configFile (mit Eltern-Verzeichnissen).
     * Pfade werden als rohe (relative/absolute) Werte aus der Datei zurückgeschrieben —
     * absolute Werte aus Resolutions werden NICHT persistiert.
     */
    persist() {
        const target = this.configFileLocation;
        mkdirSync(dirname(target), { recursive: true });
        atomicWriteFile(target, this.buildFileContent());
    }

    /**
     * Baut den Inhalt der config.json: server/health/limits + rohe Pfade.
     * @returns {Record<string, unknown>}
     */
    buildFileContent() {
        const paths = { ...this.rawPaths };
        // rohe Pfade behalten — ENV-Pfade werden nicht persistiert (Env hat Vorrang),
        // die Datei erhält die File/Default-Werte (bzw. die rohen Werte aus der Datei).
        for (const key of ['configFile', 'usersFile', 'userFolder']) {
            if (this.pathSources[key] === 'env') {
                // Env-gelockte Pfade nicht persistieren (Datei darf Env nicht überschreiben).
                delete paths[key];
            }
        }
        return {
            server: { ...this.server },
            health: { ...this.health },
            limits: { ...this.limits },
            paths
        };
    }

    /**
     * Bootstrap: legt die aufgelöste paths.configFile an (atomic write, parents mkdir,
     * Inhalt = Defaults inkl. Pfade). Loggt andernfalls.
     * @returns {{ created: boolean }}
     */
    bootstrap() {
        const target = this.configFileLocation;
        if (!existsSync(target)) {
            mkdirSync(dirname(target), { recursive: true });
            atomicWriteFile(target, {
                server: { ...DEFAULT_SETTINGS.server },
                health: { ...DEFAULT_SETTINGS.health },
                limits: { ...DEFAULT_SETTINGS.limits },
                paths: { ...DEFAULT_SETTINGS.paths }
            });
            this.logger.log(this.label, `Config-Datei erstellt: ${target}`);
            return { created: true };
        }
        this.logger.log(this.label, `Config-Datei geladen: ${target}`);
        return { created: false };
    }

    /**
     * Bootstrap-Orchestrierung (nach Config.bootstrap):
     *   1. Config-Datei sicherstellen (config.bootstrap()).
     *   2. users.json anlegen (falls fehlt) + User-Folder anlegen.
     *   3. Wenn leer: initialen Admin-Benutzer anlegen
     *      (HOME_INITIAL_USER_NAME, Default 'Admin', isAdmin: true, createdBy: null, links: []).
     * Idempotent: bestehender users.json → kein neuer Benutzer.
     *
     * @param {{ logger?: { log: Function, error: Function } }} [options]
     * @returns {Promise<{ config: Config, logger: { log: Function, error: Function }, usersStore: import('./stores/UsersStore.js').UsersStore, userFileStore: import('./stores/UserFileStore.js').UserFileStore, initialUserCreated: boolean }>}
     */
    async bootstrapEnv({ logger = null } = {}) {
        this.bootstrap();

        const log = logger || this.logger;

        const { UsersStore } = await import('./stores/UsersStore.js');
        const { UserFileStore } = await import('./stores/UserFileStore.js');

        const usersStore = new UsersStore({ config: this, logger: log });
        const userFileStore = new UserFileStore({ config: this, logger: log, usersStore });
        usersStore.setUserFileStore(userFileStore);

        usersStore.init();
        userFileStore.init();

        const users = usersStore.load();
        let initialUserCreated = false;

        if (users.length === 0) {
            const name = (typeof this.env.HOME_INITIAL_USER_NAME === 'string' && this.env.HOME_INITIAL_USER_NAME.trim() !== '')
                ? this.env.HOME_INITIAL_USER_NAME.trim()
                : 'Admin';
            const user = await usersStore.create({ name, isAdmin: true }, null);
            initialUserCreated = true;
            log.log('[Bootstrap] initialer Admin-Benutzer angelegt', {
                id: user.id,
                name,
                hash: user.hash,
                createdBy: user.createdBy
            });
        } else {
            log.log('[Bootstrap] users.json enthält Benutzer — initialer Benutzer übersprungen', { count: users.length });
        }

        return { config: this, logger: log, usersStore, userFileStore, initialUserCreated };
    }
}

/**
 * Löst einen Pfad relativ zum Projekt-Root absolut auf (absolute Pfade unverändert).
 * @param {string} root
 * @param {string} value
 * @returns {string}
 */
function resolvePathValue(root, value) {
    if (typeof value !== 'string' || value.trim() === '') return value;
    return isAbsolute(value) ? value : resolve(root, value);
}

/**
 * Schreibt eine Datei atomar (tmp + rename).
 * @param {string} target
 * @param {unknown} content
 */
function atomicWriteFile(target, content) {
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmp, JSON.stringify(content, null, 4), 'utf8');
    renameSync(tmp, target);
}

export { Config, PARAMS, DEFAULT_SETTINGS, PROJECT_ROOT, RESTART_KEYS };
