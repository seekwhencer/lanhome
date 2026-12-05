import { EventEmitter } from 'node:events';

function httpError(status, code, message) {
    const err = new Error(message);
    err.status = status;
    err.code = code;
    return err;
}

/** Deterministischer Hash (FNV-1a) für Per-Link-Jitter. */
function hashString(value) {
    let h = 2166136261;
    const str = String(value);
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return Math.abs(h);
}

function keyFor(userId, linkId) {
    return `${userId}::${linkId}`;
}

/**
 * Sammelt rekursiv alle Knoten mit gültiger id + url aus dem Link-Baum
 * (Top-Level UND verschachtelte children), flach als Array.
 */
function collectUrlLinks(links) {
    const out = [];
    const walk = (nodes) => {
        if (!Array.isArray(nodes)) return;
        for (const node of nodes) {
            if (!node || typeof node !== 'object') continue;
            if (typeof node.id === 'string' && node.id !== '' && typeof node.url === 'string' && node.url !== '') {
                out.push(node);
            }
            if (Array.isArray(node.children)) walk(node.children);
        }
    };
    walk(links);
    return out;
}

/**
 * Globaler Semaphore aus health.concurrency parallelen Checks.
 * Maximale Parallelität wird bei jedem acquire() aus der Config gelesen.
 */
class Semaphore {
    constructor() {
        this.active = 0;
        this.waiters = [];
    }

    async acquire(max) {
        const limit = Number.isInteger(max) && max >= 1 ? max : 8;
        while (this.active >= limit) {
            await new Promise((resolve) => this.waiters.push(resolve));
        }
        this.active++;
    }

    release() {
        this.active = Math.max(0, this.active - 1);
        const next = this.waiters.shift();
        if (next) next();
    }
}

/**
 * HealthService — ein Link-Loop pro URL-Link, nur für beobachtete Benutzer.
 *
 * Lebenszyklus:
 *   - watch(userId):   Loops für alle Links mit URL anlegen (sofortiger Check + Timer)
 *   - unwatch(userId): alle Loops dieses Users stoppen + Cache/In-flight leeren
 *   - updateLinks(userId, links): Reconcile — neue Loops starten, entfernte stoppen,
 *                                 Cache der überlebenden Links behalten
 *   - start()/stop(): Shutdown-Handling
 *
 * Emittiert 'change' ({ userId, linkId, status, checkedAt }) nur bei Status-Wechsel.
 */
class HealthService extends EventEmitter {
    /**
     * @param {{ config: import('../Config.js').Config, logger?: import('../Logger.js').Logger, usersStore: import('../stores/UsersStore.js').UsersStore, userFileStore: import('../stores/UserFileStore.js').UserFileStore }} options
     */
    constructor({ config, logger, usersStore, userFileStore } = {}) {
        super();
        this.config = config;
        this.label = '[HealthService]';
        this.logger = logger || { log: () => {}, error: () => {} };
        this.usersStore = usersStore;
        this.userFileStore = userFileStore;
        /** @type {Set<string>} */
        this._watched = new Set();
        /** userId → Map<linkId, { url: string, timer: NodeJS.Timeout | null }> */
        this._loops = new Map();
        /** userId → Map<linkId, { status: string, checkedAt: string, lastUrl: string }> */
        this._cache = new Map();
        /** Set von "userId::linkId"-Schlüsseln in-flight. */
        this._inFlight = new Set();
        this._semaphore = new Semaphore();
    }

    /** Watchet einen Benutzer: Loops für alle Links mit URL anlegen. */
    watch(userId) {
        if (typeof userId !== 'string' || userId === '') return;
        this._watched.add(userId);
        let links = [];
        try {
            links = this.userFileStore.getLinks(userId);
        } catch (err) {
            this.logger.error(this.label, 'watch: Links nicht lesbar', { userId, error: err.message });
            return;
        }
        this._ensureLoops(userId, links);
    }

    /** Stoppen aller Loops dieses Benutzers und Cache/In-flight leeren. */
    unwatch(userId) {
        this._watched.delete(userId);
        const loops = this._loops.get(userId);
        if (loops) {
            for (const loop of loops.values()) {
                if (loop.timer) clearTimeout(loop.timer);
            }
            this._loops.delete(userId);
        }
        this._cache.delete(userId);
        for (const key of [...this._inFlight]) {
            if (key.startsWith(`${userId}::`)) this._inFlight.delete(key);
        }
    }

    /** Reconcile nach Link-Änderung (REST oder WS). */
    updateLinks(userId, links) {
        if (!this._watched.has(userId)) return;
        const byId = new Map();
        for (const link of collectUrlLinks(links)) {
            byId.set(link.id, link);
        }

        const loops = this._loops.get(userId) ?? new Map();
        const cache = this._cache.get(userId) ?? new Map();

        // Stopp für entfernte/geänderte Links (URL oder id).
        for (const [id, loop] of loops) {
            const link = byId.get(id);
            if (!link || link.url !== loop.url) {
                if (loop.timer) clearTimeout(loop.timer);
                loops.delete(id);
                cache.delete(id);
            }
        }

        // Neue/geänderte Links starten.
        for (const [id, link] of byId) {
            if (!loops.has(id)) this._startLoop(userId, link);
        }

        this._loops.set(userId, loops);
        this._cache.set(userId, cache);
    }

    /** Status-Snapshot eines Benutzers ({ [id]: { status, checkedAt } }). */
    getStatus(userId) {
        const cache = this._cache.get(userId);
        if (!cache || cache.size === 0) return {};
        const out = {};
        for (const [id, meta] of cache) {
            if (this._inFlight.has(keyFor(userId, id))) {
                out[id] = { status: 'unknown', checkedAt: null };
            } else {
                out[id] = { status: meta.status, checkedAt: meta.checkedAt };
            }
        }
        return out;
    }

    /** Alle gecachten Status ({ [userId]: { [linkId]: { status, checkedAt } } }). */
    getAll() {
        const out = {};
        for (const userId of this._watched) {
            out[userId] = this.getStatus(userId);
        }
        return out;
    }

    /** Anzahl beobachteter Benutzer. */
    getWatchedUserCount() {
        return this._watched.size;
    }

    /** Gesamtanzahl Links (alle) aller beobachteten Benutzer. */
    getWatchedLinksCount() {
        let count = 0;
        for (const userId of this._watched) {
            try {
                const links = this.userFileStore.getLinks(userId);
                if (Array.isArray(links)) count += links.length;
            } catch { /* ignore */ }
        }
        return count;
    }

    /** Service starten (Logger/Bereitschaft). */
    start() {
        this.logger.log(this.label, 'Health-Service gestartet');
    }

    /** Shutdown: alle Timer aller Benutzer stoppen + State leeren. */
    stop() {
        for (const [userId, loops] of this._loops) {
            for (const loop of loops.values()) {
                if (loop.timer) clearTimeout(loop.timer);
            }
            this._loops.delete(userId);
        }
        this._watched.clear();
        this._cache.clear();
        this._inFlight.clear();
    }

    // ── interne helpers ────────────────────────────────────────────────────────

    /** Loops für alle Links mit URL anlegen (idempotent, inkl. children). */
    _ensureLoops(userId, links) {
        const byId = new Map();
        for (const link of collectUrlLinks(links)) {
            byId.set(link.id, link);
        }
        const loops = this._loops.get(userId) ?? new Map();
        for (const [id, link] of byId) {
            const existing = loops.get(id);
            if (existing && existing.url === link.url) continue;
            if (existing) {
                if (existing.timer) clearTimeout(existing.timer);
                loops.delete(id);
            }
            this._startLoop(userId, link);
        }
        this._loops.set(userId, loops);
    }

    /** Startet einen per-Link-Loop (sofortiger Check + Jitter-Timer). */
    _startLoop(userId, link) {
        const loops = this._loops.get(userId) ?? new Map();
        this._loops.set(userId, loops);
        if (loops.has(link.id)) return; // idempotent — laufender Loop bleibt

        const intervalSec = Math.max(1, this._intervalSec());
        const jitterMs = (hashString(link.id) % intervalSec) * 1000;
        const url = link.url;
        const loop = { url, timer: null };
        loops.set(link.id, loop);

        // Sofortiger Check beim Erzeugen.
        void this._check(userId, link.id, url).finally(() => {
            if (this._loops.get(userId)?.get(link.id) !== loop) return;
            loop.timer = setTimeout(() => this._tick(userId, link.id, url, loop), intervalSec * 1000 + jitterMs);
        });
    }

    /** Periodischer Timer-Tick. */
    async _tick(userId, linkId, url, loop) {
        if (this._loops.get(userId)?.get(linkId) !== loop) return;
        await this._check(userId, linkId, url);
        if (this._loops.get(userId)?.get(linkId) !== loop) return;
        const intervalSec = Math.max(1, this._intervalSec());
        loop.timer = setTimeout(() => this._tick(userId, linkId, url, loop), intervalSec * 1000);
    }

    /** Ein HTTP-Check eines einzelnen Links. Fehler nie werfen → down. */
    async _check(userId, linkId, url) {
        const key = keyFor(userId, linkId);
        if (this._inFlight.has(key)) return;
        this._inFlight.add(key);
        const timeoutMs = this._timeoutMs();
        let status;
        let checkedAt = new Date().toISOString();
        try {
            await this._semaphore.acquire(this._concurrency());
            try {
                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), timeoutMs);
                try {
                    const res = await fetch(url, { signal: controller.signal, redirect: 'follow' });
                    status = res.status < 400 ? 'up' : 'down';
                } finally {
                    clearTimeout(timer);
                }
            } finally {
                this._semaphore.release();
            }
        } catch (err) {
            status = 'down';
        } finally {
            this._inFlight.delete(key);
        }
        this._applyStatus(userId, linkId, url, status, checkedAt);
    }

    /** Cache + Dedup-Event. */
    _applyStatus(userId, linkId, url, status, checkedAt) {
        if (!this._watched.has(userId)) return;
        const cache = this._cache.get(userId) ?? new Map();
        const prev = cache.get(linkId);
        cache.set(linkId, { status, checkedAt, lastUrl: url });
        this._cache.set(userId, cache);
        if (!prev || prev.status !== status) {
            this.emit('change', { userId, linkId, status, checkedAt });
        }
    }

    _intervalSec() {
        const v = this.config?.health?.intervalSec;
        return Number.isInteger(v) && v >= 1 ? v : 30;
    }

    _timeoutMs() {
        const v = this.config?.health?.timeoutMs;
        return Number.isInteger(v) && v >= 1 ? v : 10000;
    }

    _concurrency() {
        const v = this.config?.health?.concurrency;
        return Number.isInteger(v) && v >= 1 ? v : 8;
    }
}

export { HealthService, hashString };
