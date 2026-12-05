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
 * UsersRouter — BASE /api/users.
 * GET: Picker-Liste (öffentlich, hash nur für Admins, isCreator relativ zum Aktor).
 * POST: nur Admins — erzeugt Benutzer (+ User-Datei).
 * DELETE: nur der Ersteller (initialer Benutzer nie) — 204.
 * PUT: nur Admins — isAdmin-Toggle (initialer Benutzer nicht degradierbar).
 */
class UsersRouter {
    /**
     * @param {{ config: import('../Config.js').Config, logger?: import('../Logger.js').Logger, usersStore: import('../stores/UsersStore.js').UsersStore, userFileStore: import('../stores/UserFileStore.js').UserFileStore }} options
     */
    constructor({ config, logger, usersStore, userFileStore } = {}) {
        this.config = config;
        this.label = '[UsersRouter]';
        this.logger = logger || { log: () => {}, error: () => {} };
        this.usersStore = usersStore;
        this.userFileStore = userFileStore;

        this.router = express.Router();
        this.define();
    }

    _actor(req) {
        const actorId = req.header('X-User-Id');
        if (!actorId) return null;
        let users = [];
        try { users = this.usersStore.load(); } catch { users = []; }
        return users.find(u => u.id === actorId) ?? null;
    }

    define() {
        this.router.get('/api/users', wrap(async (req, res) => {
            const actor = this._actor(req);
            const actorId = actor?.id ?? null;
            const list = this.usersStore.getPickerList(actorId);
            res.status(200).json(list);
        }));

        this.router.post('/api/users', wrap(async (req, res) => {
            const actor = this._actor(req);
            if (!actor) {
                return res.status(401).json({ error: 'Unauthorized', code: 'unauthorized' });
            }
            if (!actor.isAdmin) {
                return res.status(403).json({ error: 'Forbidden', code: 'forbidden' });
            }
            const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
            const name = typeof body.name === 'string' ? body.name.trim() : '';
            if (!name || name.length > 64) {
                return res.status(400).json({ error: 'name ist erforderlich (1–64 Zeichen)', code: 'invalid_name' });
            }
            const created = await this.usersStore.create({ name }, actor.id);
            let file = null;
            try { file = this.userFileStore.load(created.id); } catch { /* ignore */ }
            res.status(201).json({
                id: created.id,
                hash: created.hash,
                name: file?.name ?? name,
                avatar: file?.avatar ?? '',
                isAdmin: created.isAdmin,
                createdBy: created.createdBy,
                createdAt: created.createdAt
            });
        }));

        this.router.delete('/api/users/:id', wrap(async (req, res) => {
            const actor = this._actor(req);
            if (!actor) {
                return res.status(401).json({ error: 'Unauthorized', code: 'unauthorized' });
            }
            let users = [];
            try { users = this.usersStore.load(); } catch { users = []; }
            const target = users.find(u => u.id === req.params.id);
            if (!target) {
                return res.status(404).json({ error: 'Benutzer nicht gefunden', code: 'not_found' });
            }
            if (target.createdBy === null) {
                return res.status(409).json({ error: 'Initialen Benutzer ist nicht löschbar', code: 'initial_user_protected' });
            }
            try {
                await this.usersStore.delete(target.id, actor.id);
            } catch (err) {
                // store-Fehler: 403 oder 404 → weiterrelaisen
                return sendError(res, err);
            }
            res.status(204).end();
        }));

        this.router.put('/api/users/:id', wrap(async (req, res) => {
            const actor = this._actor(req);
            if (!actor) {
                return res.status(401).json({ error: 'Unauthorized', code: 'unauthorized' });
            }
            if (!actor.isAdmin) {
                return res.status(403).json({ error: 'Forbidden', code: 'forbidden' });
            }
            const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
            if (typeof body.isAdmin !== 'boolean') {
                return res.status(400).json({ error: 'isAdmin muss ein Boolean sein', code: 'invalid_patch' });
            }
            let users = [];
            try { users = this.usersStore.load(); } catch { users = []; }
            const target = users.find(u => u.id === req.params.id);
            if (!target) {
                return res.status(404).json({ error: 'Benutzer nicht gefunden', code: 'not_found' });
            }
            if (target.createdBy === null && body.isAdmin === false) {
                return res.status(409).json({ error: 'Initialer Benutzer muss Admin bleiben', code: 'initial_user_protected' });
            }
            const updated = this.usersStore.update(target.id, { isAdmin: body.isAdmin }, actor.id);
            res.status(200).json({
                id: updated.id,
                isAdmin: updated.isAdmin,
                createdBy: updated.createdBy,
                createdAt: updated.createdAt
            });
        }));
    }
}

export { UsersRouter };
