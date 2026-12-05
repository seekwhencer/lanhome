import { WebSocketServer } from 'ws';
import { isUuid } from '../utils/validate.js';

const CLOSE_INVALID_USER = 4004;

/** Settings-Subset aus dem User-File. */
function buildSettings(file) {
    return {
        name: file?.name ?? '',
        avatar: file?.avatar ?? '',
        backgroundImage: file?.backgroundImage ?? '',
        radius: file?.radius ?? 10,
        primaryColor: file?.primaryColor ?? '#3b82f6',
        secondaryColor: file?.secondaryColor ?? '#60a5fa',
        theme: file?.theme ?? 'auto'
    };
}

function settingsChanged(a, b) {
    if (!a || !b) return true;
    return a.name !== b.name || a.avatar !== b.avatar || a.backgroundImage !== b.backgroundImage
        || a.radius !== b.radius || a.primaryColor !== b.primaryColor || a.secondaryColor !== b.secondaryColor
        || a.theme !== b.theme;
}

function linksChanged(a, b) {
    if (!a || !b) return true;
    return JSON.stringify(a.links) !== JSON.stringify(b.links);
}

/**
 * LinksWebSocket — user-scoped WebSocketServer (/links?user=<id>), noServer-Modus.
 *
 * - Snapshot auf Connect ({ type: 'snapshot', data: { userId, settings, links, health } })
 * - Links-Änderung → { type: 'links', data: { userId, settings, links, health } }
 * - Settings-Änderung → { type: 'settings', data: { userId, settings, links } }
 * - Health-Änderung → { type: 'health', data: { userId, health: { [id]: { status, checkedAt } } } }
 * - Max. 1 Frame / 100 ms pro Benutzer (Interleaving via In-Flight-Queue)
 * - Watch-Lebenszyklus: erster Client → healthService.watch(userId), letzter Disconnect → unwatch
 */
class LinksWebSocket {
    /**
     * @param {{ config: import('../Config.js').Config, logger?: import('../Logger.js').Logger, usersStore: import('../stores/UsersStore.js').UsersStore, userFileStore: import('../stores/UserFileStore.js').UserFileStore, healthService: import('../services/HealthService.js').HealthService }} options
     */
    constructor({ config, logger, usersStore, userFileStore, healthService } = {}) {
        this.config = config;
        this.label = '[LinksWebSocket]';
        this.logger = logger || { log: () => {}, error: () => {} };
        this.usersStore = usersStore;
        this.userFileStore = userFileStore;
        this.healthService = healthService;

        this.wss = new WebSocketServer({ noServer: true });
        this.wss.on('connection', (ws) => this.onConnection(ws));
        this.wss.on('error', (err) => this.logger.error(this.label, 'wss error:', err.message));

        /** userId → Set<ws> */
        this.connections = new Map();
        /** userId → { timer: NodeJS.Timeout | null, pending: { type: string, buildData: () => object } | null } */
        this._throttle = new Map();
        /** userId → last-known user-file snapshot (für settings/links-Unterscheidung) */
        this._lastSnapshots = new Map();
    }

    /**
     * Zentraler Upgrade-Einstieg aus dem Server (noServer-Modus).
     * @param {import('node:http').IncomingMessage} request
     * @param {import('node:stream').Duplex} socket
     * @param {Buffer} head
     */
    handleUpgrade(request, socket, head) {
        let url;
        try {
            url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
        } catch {
            socket.destroy();
            return;
        }

        const userId = url.searchParams.get('user');
        const users = this.usersStore?.load() ?? [];
        const user = userId ? users.find(u => u.id === userId) : null;

        this.wss.handleUpgrade(request, socket, head, (ws) => {
            if (!user || !isUuid(userId)) {
                try {
                    ws.send(JSON.stringify({ type: 'error', data: { code: 'invalid_user', message: 'Unbekannter Benutzer' } }));
                } catch { /* ignore */ }
                try { ws.close(CLOSE_INVALID_USER, 'invalid user'); } catch { /* ignore */ }
                return;
            }
            ws.userId = user.id;
            this.wss.emit('connection', ws, request);
        });
    }

    /** Verbindung: Snapshot + Watch + Subscribe. */
    onConnection(ws) {
        const userId = ws.userId;
        let sockets = this.connections.get(userId);
        if (!sockets) {
            sockets = new Set();
            this.connections.set(userId, sockets);
        }
        sockets.add(ws);
        const first = sockets.size === 1;

        if (first) this.healthService.watch(userId);

        // letzter bekannte Snapshot initialisieren (für settings/links-Unterscheidung)
        try {
            this._lastSnapshots.set(userId, this.userFileStore.load(userId));
        } catch { /* ignore — Datei ggf. gelöscht */ }

        // 1) Snapshot an alle Clients dieses Users (inkl. dieses Clients)
        this._sendFrame(userId, {
            type: 'snapshot',
            buildData: () => this._buildSnapshot(userId)
        });

        // 2) Auf Store-Änderungen für diesen Benutzer subscriben
        const onChange = (evt) => {
            if (!evt || evt.userId !== userId) return;
            let file;
            try {
                file = this.userFileStore.load(userId);
            } catch (err) {
                this.logger.error(this.label, 'Store-Change: User-Datei nicht lesbar', { userId, error: err.message });
                this._closeUser(userId, 'user_deleted', 'user deleted');
                return;
            }

            // Health-Loops rekonscliieren (neue/verworfene Links)
            try {
                this.healthService.updateLinks(userId, file.links);
            } catch (err) {
                this.logger.error(this.label, 'HealthService.updateLinks fehlerhaft', { userId, error: err.message });
            }

            const last = this._lastSnapshots.get(userId);
            const linksCh = linksChanged(last, file);
            const settingsCh = settingsChanged(last, file);
            if (linksCh) {
                this._throttledSend(userId, 'links', () => this._buildLinksFrame(userId));
            } else if (settingsCh) {
                this._throttledSend(userId, 'settings', () => this._buildSettingsFrame(userId));
            }
            this._lastSnapshots.set(userId, file);
        };
        this.userFileStore.on('change', onChange);

        // 3) Auf Health-Änderungen subscriben
        const onHealth = (evt) => {
            if (!evt || evt.userId !== userId) return;
            this._throttledSend(userId, 'health', () => this._buildHealthFrame(userId));
        };
        this.healthService.on('change', onHealth);

        const cleanup = () => {
            this.userFileStore.off('change', onChange);
            this.healthService.off('change', onHealth);
            const set = this.connections.get(userId);
            if (set) {
                set.delete(ws);
                if (set.size === 0) {
                    this.connections.delete(userId);
                    this._lastSnapshots.delete(userId);
                    this.healthService.unwatch(userId);
                } else {
                    this.connections.set(userId, set);
                }
            }
            this.logger.log(this.label, 'Client getrennt', { userId });
        };
        ws.on('close', cleanup);
        ws.on('error', cleanup);
    }

    /** Sendet einen Frame sofort (kein Throttle) an alle sockets dieses Users. */
    _sendFrame(userId, { type, buildData }) {
        const sockets = this.connections.get(userId);
        if (!sockets || sockets.size === 0) return;
        let data;
        try {
            data = buildData();
        } catch (err) {
            this.logger.error(this.label, `Frame ${type} konnte nicht gebaut werden`, { userId, error: err.message });
            return;
        }
        if (!data) return;
        const frame = JSON.stringify({ type, data });
        for (const ws of sockets) {
            if (ws.readyState === ws.OPEN) {
                try { ws.send(frame); } catch { /* ignore */ }
            }
        }
    }

    /** Throttled-Send: max. 1 Frame / 100 ms pro Benutzer (Pending wird koalesziert). */
    _throttledSend(userId, type, buildData) {
        let entry = this._throttle.get(userId);
        if (!entry) {
            entry = { timer: null, pending: null };
            this._throttle.set(userId, entry);
        }
        entry.pending = { type, buildData };
        if (entry.timer) return; // Fenster aktiv → Pending koaleszieren

        const frame = entry.pending;
        entry.pending = null; // sofort konsumieren — beim Timer-Ende gibt es NICHTS zu schicken
        entry.timer = setTimeout(() => {
            entry.timer = null;
            const p = entry.pending;
            entry.pending = null;
            if (p && this.connections.get(userId)?.size > 0) {
                this._throttledSend(userId, p.type, p.buildData);
            }
        }, 100);
        this._sendFrame(userId, frame);
    }

    /** Schließt alle Clients eines Users mit Fehler-Frame + Close-Code. */
    _closeUser(userId, code, message) {
        const sockets = this.connections.get(userId);
        if (!sockets) return;
        const frame = JSON.stringify({ type: 'error', data: { code, message } });
        for (const ws of sockets) {
            try { ws.send(frame); } catch { /* ignore */ }
            try { ws.close(CLOSE_INVALID_USER, message); } catch { /* ignore */ }
        }
        this.connections.delete(userId);
        this._lastSnapshots.delete(userId);
        this.healthService.unwatch(userId);
    }

    // Frame-Builders ───────────────────────────────────────────────────────────

    _buildSnapshot(userId) {
        const file = this.userFileStore.load(userId);
        return {
            userId,
            settings: buildSettings(file),
            links: file.links,
            health: this.healthService.getStatus(userId)
        };
    }

    _buildLinksFrame(userId) {
        const file = this.userFileStore.load(userId);
        return {
            userId,
            settings: buildSettings(file),
            links: file.links,
            health: this.healthService.getStatus(userId)
        };
    }

    _buildSettingsFrame(userId) {
        const file = this.userFileStore.load(userId);
        return {
            userId,
            settings: buildSettings(file),
            links: file.links
        };
    }

    _buildHealthFrame(userId) {
        return {
            userId,
            health: this.healthService.getStatus(userId)
        };
    }

    /** Anzahl aktiver Clients (für Health-Routing-Sicht). */
    userConnectionCount(userId) {
        return this.connections.get(userId)?.size ?? 0;
    }

    /** Graceful close: alle Clients terminieren + wss schließen. */
    close() {
        // Pending-Timers leeren
        for (const entry of this._throttle.values()) {
            if (entry.timer) clearTimeout(entry.timer);
            entry.timer = null;
            entry.pending = null;
        }
        this._throttle.clear();

        for (const [userId, sockets] of this.connections) {
            for (const ws of sockets) {
                try { ws.terminate(); } catch { /* ignore */ }
            }
            this.healthService.unwatch(userId);
        }
        this.connections.clear();
        this._lastSnapshots.clear();
        try { this.wss.close(); } catch { /* ignore */ }
    }
}

export { LinksWebSocket };
