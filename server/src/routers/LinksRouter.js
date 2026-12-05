import express from 'express';
import crypto from 'node:crypto';
import { sanitizeLinks } from '../utils/validate.js';

function requireUser(usersStore) {
    return (req, res, next) => {
        const userId = req.header('X-User-Id');
        if (!userId || typeof userId !== 'string') {
            return res.status(401).json({ error: 'Unauthorized', code: 'unauthorized' });
        }
        let users;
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

function nodeId() {
    return crypto.randomUUID();
}

function buildNode(input = {}) {
    const node = { id: nodeId() };
    if (typeof input.label === 'string' && input.label.trim() !== '') node.label = input.label.trim();
    if (typeof input.url === 'string' && input.url.trim() !== '') node.url = input.url.trim();
    if (typeof input.icon === 'string' && input.icon.trim() !== '') node.icon = input.icon.trim();
    if (typeof input.expanded === 'boolean') node.expanded = input.expanded;
    if (Array.isArray(input.children)) node.children = sanitizeLinks(input.children);
    return node;
}

function findNode(links, id) {
    for (const node of links) {
        if (node.id === id) return node;
        if (Array.isArray(node.children)) {
            const found = findNode(node.children, id);
            if (found) return found;
        }
    }
    return null;
}

function findParentInfo(links, id) {
    for (let i = 0; i < links.length; i++) {
        const node = links[i];
        if (node.id === id) return { parent: null, index: i, node };
        if (Array.isArray(node.children)) {
            const found = findParentInfo(node.children, id);
            if (found) return { parent: node, index: found.index, node: found.node };
        }
    }
    return null;
}

/** Tiefe-First-Update — ändert/ersetzt Knoten mit id in-place (kopieren). */
function updateNode(links, id, patch) {
    return links.map((node) => {
        if (node.id === id) {
            const next = { ...node };
            if (patch.label !== undefined) {
                next.label = patch.label;
            }
            if (patch.url !== undefined) {
                if (patch.url === '' || patch.url === null) delete next.url;
                else next.url = patch.url;
            }
            if (patch.icon !== undefined) {
                if (patch.icon === '' || patch.icon === null) delete next.icon;
                else next.icon = patch.icon;
            }
            if (patch.expanded !== undefined) next.expanded = patch.expanded;
            if (patch.children !== undefined) next.children = sanitizeLinks(patch.children);
            if (!Array.isArray(next.children)) next.children = [];
            return next;
        }
        if (Array.isArray(node.children)) {
            return { ...node, children: updateNode(node.children, id, patch) };
        }
        return node;
    });
}

function deleteNode(links, id) {
    const out = [];
    for (const node of links) {
        if (node.id === id) continue; // node + children mitgelöscht
        if (Array.isArray(node.children)) {
            out.push({ ...node, children: deleteNode(node.children, id) });
        } else {
            out.push(node);
        }
    }
    return out;
}

function addChild(links, parentId, child) {
    return links.map((node) => {
        if (node.id === parentId) {
            return { ...node, children: [...(Array.isArray(node.children) ? node.children : []), child] };
        }
        if (Array.isArray(node.children)) {
            return { ...node, children: addChild(node.children, parentId, child) };
        }
        return node;
    });
}

/**
 * LinksRouter — BASE /api/links (user-scoped via X-User-Id).
 * alle mutating Routen validieren → save → WS-Broadcast via Store-Event.
 */
class LinksRouter {
    /**
     * @param {{ config: import('../Config.js').Config, logger?: import('../Logger.js').Logger, usersStore: import('../stores/UsersStore.js').UsersStore, userFileStore: import('../stores/UserFileStore.js').UserFileStore }} options
     */
    constructor({ config, logger, usersStore, userFileStore } = {}) {
        this.config = config;
        this.label = '[LinksRouter]';
        this.logger = logger || { log: () => {}, error: () => {} };
        this.usersStore = usersStore;
        this.userFileStore = userFileStore;

        this.router = express.Router();
        this.requireUser = requireUser(usersStore);
        this.define();
    }

    define() {
        this.router.use('/api/links', this.requireUser);

        this.router.get('/api/links', wrap(async (req, res) => {
            const links = this.userFileStore.getLinks(req.userId);
            res.status(200).json(links);
        }));

        this.router.post('/api/links', wrap(async (req, res) => {
            const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
            const node = buildNode(body);
            if (!node.label) return res.status(400).json({ error: 'label ist erforderlich', code: 'validation_error' });

            const file = this.userFileStore.load(req.userId);
            const links = [...(file.links ?? []), node];
            const next = { ...file, links };
            const saved = await this.userFileStore.save(req.userId, next);
            const created = findNode(saved.links, node.id) ?? node;
            res.status(201).json(created);
        }));

        this.router.post('/api/links/reorder', wrap(async (req, res) => {
            const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
            if (!Array.isArray(body.items)) {
                return res.status(400).json({ error: 'items muss ein Array sein', code: 'validation_error' });
            }
            const file = this.userFileStore.load(req.userId);
            const links = sanitizeLinks(body.items);
            const next = { ...file, links };
            await this.userFileStore.save(req.userId, next);
            res.status(200).json({ ok: true });
        }));

        this.router.post('/api/links/:id/children', wrap(async (req, res) => {
            const parentId = req.params.id;
            const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
            const child = buildNode(body);
            if (!child.label) return res.status(400).json({ error: 'label ist erforderlich', code: 'validation_error' });

            const file = this.userFileStore.load(req.userId);
            if (!findNode(file.links ?? [], parentId)) {
                return res.status(404).json({ error: 'Eltern-Link nicht gefunden', code: 'not_found' });
            }
            const links = addChild(file.links ?? [], parentId, child);
            const next = { ...file, links };
            const saved = await this.userFileStore.save(req.userId, next);
            const created = findNode(saved.links, child.id) ?? child;
            res.status(201).json(created);
        }));

        this.router.put('/api/links/:id', wrap(async (req, res) => {
            const id = req.params.id;
            const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
            const supported = ['label', 'url', 'icon', 'expanded', 'children'];
            const patch = {};
            let hasField = false;
            for (const key of supported) {
                if (body[key] !== undefined) {
                    patch[key] = body[key];
                    hasField = true;
                }
            }
            if (!hasField) {
                return res.status(400).json({ error: 'Keine bearbeitbare Felder im Body', code: 'validation_error' });
            }
            if (patch.label !== undefined && (typeof patch.label !== 'string' || patch.label.trim() === '')) {
                return res.status(400).json({ error: 'label muss ein nicht-leerer String sein', code: 'validation_error' });
            }
            if (patch.expanded !== undefined && typeof patch.expanded !== 'boolean') {
                return res.status(400).json({ error: 'expanded muss ein Boolean sein', code: 'validation_error' });
            }
            if (patch.children !== undefined && !Array.isArray(patch.children)) {
                return res.status(400).json({ error: 'children muss ein Array sein', code: 'validation_error' });
            }
            if (patch.url !== undefined && patch.url !== '' && patch.url !== null && typeof patch.url !== 'string') {
                return res.status(400).json({ error: 'url muss ein String sein', code: 'validation_error' });
            }
            if (patch.icon !== undefined && patch.icon !== '' && patch.icon !== null && typeof patch.icon !== 'string') {
                return res.status(400).json({ error: 'icon muss ein String sein', code: 'validation_error' });
            }

            if (patch.label !== undefined) patch.label = patch.label.trim();
            if (patch.url !== undefined && patch.url !== '' && patch.url !== null) patch.url = String(patch.url).trim();
            if (patch.icon !== undefined && patch.icon !== '' && patch.icon !== null) patch.icon = String(patch.icon).trim();

            const file = this.userFileStore.load(req.userId);
            const existing = findNode(file.links ?? [], id);
            if (!existing) {
                return res.status(404).json({ error: 'Link nicht gefunden', code: 'not_found' });
            }

            const links = updateNode(file.links ?? [], id, patch);
            const next = { ...file, links };
            const saved = await this.userFileStore.save(req.userId, next);
            const updated = findNode(saved.links, id) ?? existing;
            res.status(200).json(updated);
        }));

        this.router.delete('/api/links/:id', wrap(async (req, res) => {
            const id = req.params.id;
            const file = this.userFileStore.load(req.userId);
            if (!findNode(file.links ?? [], id)) {
                return res.status(404).json({ error: 'Link nicht gefunden', code: 'not_found' });
            }
            const links = deleteNode(file.links ?? [], id);
            const next = { ...file, links };
            await this.userFileStore.save(req.userId, next);
            res.status(204).end();
        }));
    }
}

export { LinksRouter };
