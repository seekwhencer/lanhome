import express from 'express';

const ALLOWED_FIELDS = ['name', 'avatar', 'backgroundImage', 'radius', 'primaryColor', 'secondaryColor', 'theme'];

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

function requireUser(usersStore) {
    return (req, res, next) => {
        const userId = req.header('X-User-Id');
        if (!userId || typeof userId !== 'string') {
            return res.status(401).json({ error: 'Unauthorized', code: 'unauthorized' });
        }
        let users = [];
        try { users = usersStore.load(); } catch { users = []; }
        const user = users.find(u => u.id === userId);
        if (!user) {
            return res.status(401).json({ error: 'Unauthorized', code: 'unauthorized' });
        }
        req.user = user;
        req.userId = user.id;
        next();
    };
}

function settingsOf(file) {
    return {
        name: file.name,
        avatar: file.avatar ?? '',
        backgroundImage: file.backgroundImage ?? '',
        radius: file.radius ?? 10,
        primaryColor: file.primaryColor ?? '#3b82f6',
        secondaryColor: file.secondaryColor ?? '#60a5fa',
        theme: file.theme ?? 'auto'
    };
}

/**
 * UserRouter — BASE /api/me (Eigentümer-only).
 * GET: { id, name, avatar, isAdmin, settings, links }
 * PUT: partielles Update der User-Settings → 200 { settings, links }
 */
class UserRouter {
    /**
     * @param {{ config: import('../Config.js').Config, logger?: import('../Logger.js').Logger, usersStore: import('../stores/UsersStore.js').UsersStore, userFileStore: import('../stores/UserFileStore.js').UserFileStore }} options
     */
    constructor({ config, logger, usersStore, userFileStore } = {}) {
        this.config = config;
        this.label = '[UserRouter]';
        this.logger = logger || { log: () => {}, error: () => {} };
        this.usersStore = usersStore;
        this.userFileStore = userFileStore;

        this.router = express.Router();
        this.requireUser = requireUser(usersStore);
        this.define();
    }

    define() {
        this.router.use('/api/me', this.requireUser);

        this.router.get('/api/me', wrap(async (req, res) => {
            const file = this.userFileStore.load(req.userId);
            res.status(200).json({
                id: req.userId,
                name: file.name,
                avatar: file.avatar ?? '',
                isAdmin: !!req.user?.isAdmin,
                settings: settingsOf(file),
                links: file.links ?? []
            });
        }));

        this.router.put('/api/me', wrap(async (req, res) => {
            const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
            const patch = {};
            let hasField = false;
            for (const key of ALLOWED_FIELDS) {
                if (body[key] !== undefined) {
                    patch[key] = body[key];
                    hasField = true;
                }
            }
            if (!hasField) {
                return res.status(400).json({ error: 'Keine bearbeitbare Felder im Body', code: 'validation_error' });
            }

            if (patch.name !== undefined && typeof patch.name !== 'string') {
                return res.status(400).json({ error: 'name muss ein String sein (1–64 Zeichen)', code: 'validation_error' });
            }
            if (patch.name !== undefined && patch.name.trim() === '') {
                return res.status(400).json({ error: 'name darf nicht leer sein', code: 'validation_error' });
            }
            if (patch.name !== undefined) patch.name = patch.name.trim();
            if (patch.avatar !== undefined && patch.avatar !== '' && typeof patch.avatar !== 'string') {
                return res.status(400).json({ error: 'avatar muss ein String sein', code: 'validation_error' });
            }
            if (patch.backgroundImage !== undefined && patch.backgroundImage !== '' && typeof patch.backgroundImage !== 'string') {
                return res.status(400).json({ error: 'backgroundImage muss ein String sein', code: 'validation_error' });
            }
            if (patch.radius !== undefined && (!Number.isInteger(patch.radius) || patch.radius < 0 || patch.radius > 30)) {
                return res.status(400).json({ error: 'radius muss eine Ganzzahl zwischen 0 und 30 sein', code: 'validation_error' });
            }
            if (patch.primaryColor !== undefined && (typeof patch.primaryColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(patch.primaryColor))) {
                return res.status(400).json({ error: 'primaryColor muss eine Hex-Farbe (#rrggbb) sein', code: 'validation_error' });
            }
            if (patch.secondaryColor !== undefined && (typeof patch.secondaryColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(patch.secondaryColor))) {
                return res.status(400).json({ error: 'secondaryColor muss eine Hex-Farbe (#rrggbb) sein', code: 'validation_error' });
            }
            if (patch.theme !== undefined && !['light', 'dark', 'auto'].includes(patch.theme)) {
                return res.status(400).json({ error: 'theme muss light, dark oder auto sein', code: 'validation_error' });
            }

            const file = this.userFileStore.load(req.userId);
            const next = { ...file, ...patch };
            const saved = await this.userFileStore.save(req.userId, next);
            res.status(200).json({
                settings: settingsOf(saved),
                links: saved.links ?? []
            });
        }));
    }
}

export { UserRouter };
