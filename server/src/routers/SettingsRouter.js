import express from 'express';

function sendError(res, err) {
    if (res.headersSent) return;
    const status = Number.isInteger(err?.status) ? err.status : 500;
    const code = err?.code || (status === 500 ? 'internal_error' : 'error');
    const body = { error: err?.message || 'Internal server error', code };
    if (Array.isArray(err?.errors)) body.details = err.errors;
    res.status(status).json(body);
}

function wrap(fn) {
    return (req, res, next) => {
        Promise.resolve(fn(req, res, next)).catch(err => sendError(res, err));
    };
}

/**
 * SettingsRouter — BASE /api/settings.
 * GET: alle System-Settings (getSettings, inkl. Env-Lock-Badges, read-only Pfade).
 * PUT: nur Admins — config.updateSettings(body).
 *
 * Env-gelockte Werte (z. B. SERVER_PORT, HEALTH_* wenn gesetzt) werden im Patch
 * still verworfen (Env hat Vorrang); Pfade werden immer verworfen (UI-read-only).
 */
class SettingsRouter {
    /**
     * @param {{ config: import('../Config.js').Config, logger?: import('../Logger.js').Logger, usersStore: import('../stores/UsersStore.js').UsersStore }} options
     */
    constructor({ config, logger, usersStore } = {}) {
        this.config = config;
        this.label = '[SettingsRouter]';
        this.logger = logger || { log: () => {}, error: () => {} };
        this.usersStore = usersStore;

        this.router = express.Router();
        this.define();
    }

    define() {
        this.router.get('/api/settings', wrap(async (req, res) => {
            const settings = this.config.getSettings();
            res.status(200).json(settings);
        }));

        this.router.put('/api/settings', wrap(async (req, res) => {
            const userId = req.header('X-User-Id');
            let users = [];
            try { users = this.usersStore.load(); } catch { users = []; }
            const actor = userId ? users.find(u => u.id === userId) : null;
            if (!actor) {
                return res.status(401).json({ error: 'Unauthorized', code: 'unauthorized' });
            }
            if (!actor.isAdmin) {
                return res.status(403).json({ error: 'Forbidden', code: 'forbidden' });
            }
            const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
            // Pfade + env-gelockte Werte werden in config.updateSettings() still verworfen
            // (Env hat immer Vorrang; Pfade sind read-only).
            const { applied, restartRequired } = this.config.updateSettings(body);
            res.status(200).json({ applied, restartRequired });
        }));
    }
}

export { SettingsRouter };
