import { readFileSync, existsSync, mkdirSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { atomicWriteFile } from '../utils/atomicWrite.js';
import { fileNameFor } from '../utils/hash.js';
import { normalizeUserFile, validateUserSettings, ValidationError } from '../utils/validate.js';

function httpError(status, code, message) {
    const err = new Error(message);
    err.status = status;
    err.code = code;
    return err;
}

/**
 * UserFileStore — verwaltet `<userFolder>/<hash>.json` (User-Settings + Links).
 *
 * Design: keine In-Memory-Cache — jede Methode liest die Datei frisch.
 * Corrupt/missing files werden gemeldet + defensiv zurückgegeben (nie Crash)
 * — die Datei wird NICHT still überschrieben.
 */
class UserFileStore extends EventEmitter {
    /**
     * @param {{ config: import('../Config.js').Config, logger?: import('../Logger.js').Logger, usersStore: import('./UsersStore.js').UsersStore }} [options]
     */
    constructor({ config, logger, usersStore } = {}) {
        super();
        this.config = config;
        this.label = '[UserFileStore]';
        this.logger = logger || { log: () => {}, error: () => {} };
        this.usersStore = usersStore;
        this.userFolder = config.resolvedPaths.userFolder;
        this.limits = {
            maxDepth: config.limits.maxDepth,
            maxEntries: config.limits.maxEntries
        };
    }

    /** Legt den User-Folder an (falls fehlt). */
    init() {
        mkdirSync(this.userFolder, { recursive: true });
    }

    /**
     * Dateipfad für einen Benutzer (Registry-Lookup → hash → fileNameFor).
     * Wirft 404, wenn der Benutzer nicht in der Registry existiert.
     */
    filePathFor(userId) {
        const users = this.usersStore?.load() ?? [];
        const user = users.find(u => u.id === userId);
        if (!user) throw httpError(404, 'not_found', 'Benutzer nicht gefunden');
        return path.join(this.userFolder, fileNameFor(user.hash));
    }

    /**
     * Liefert das validated Snapshot eines Benutzers.
     * Fehlende/korrupte/ungültige Datei → error-log + Default-Objekt (kein Crash).
     */
    load(userId) {
        const filePath = this.filePathFor(userId);
        let parsed;
        try {
            parsed = JSON.parse(readFileSync(filePath, 'utf8'));
        } catch (err) {
            this.logger.error(this.label, 'User-Datei unlesbar/fehlende Datei — Fallback auf Default', { userId, error: err.message });
            return this.defaultFile(userId);
        }
        const normalized = normalizeUserFile(parsed);
        const { valid, errors } = validateUserSettings(normalized, this.limits);
        if (!valid) {
            this.logger.error(this.label, 'User-Datei ungültig — Fallback auf Default', { userId, errors });
            return this.defaultFile(userId);
        }
        return normalized;
    }

    /** Default-Objekt (id + Name aus dem Aufrufer, sonst 'Unknown'). */
    defaultFile(userId) {
        return normalizeUserFile({ id: userId, name: 'Unknown' });
    }

    /** Default-Datei-Builder (pure/utility). `{ id, name }` → vollständiges Default-Objekt. */
    defaultNewFile({ id, name } = {}) {
        return normalizeUserFile({ id, name });
    }

    /**
     * Erstellt die User-Datei (falls noch nicht vorhanden) und gibt sie zurück.
     * Idempotent: vorhandene + valide Datei → load().
     * @param {{ id: string, hash: string }} entry
     * @param {{ name?: string }} [options]
     */
    async ensureNewFile(entry, { name } = {}) {
        const filePath = path.join(this.userFolder, fileNameFor(entry.hash));
        if (existsSync(filePath)) {
            return this.load(entry.id);
        }
        const next = this.defaultNewFile({ id: entry.id, name: name ?? 'Unknown' });
        this._writeFile(filePath, next);
        this.emit('change', { userId: entry.id, kind: 'created' });
        return next;
    }

    /**
     * Validiert + persistiert einen neuen Datei-Inhalt (atomar).
     * @param {string} userId
     * @param {object} next
     */
    async save(userId, next) {
        const filePath = this.filePathFor(userId);
        const normalized = normalizeUserFile(next);
        if (normalized.id !== userId) {
            throw new ValidationError([`id des Inhalts (${normalized.id}) muss zu userId (${userId}) passen`]);
        }
        const { valid, errors } = validateUserSettings(normalized, this.limits);
        if (!valid) throw new ValidationError(errors);
        this._writeFile(filePath, normalized);
        this.emit('change', { userId, kind: 'saved' });
        return normalized;
    }

    /** Links-Liste des Snapshots. */
    getLinks(userId) {
        return this.load(userId).links;
    }

    /** Findet einen Knoten per id (read-only). */
    getById(userId, linkId) {
        let found = null;
        this.walk(userId, ({ node }) => { if (node.id === linkId) found = node; });
        return found;
    }

    /** Findet { parent, index, node } eines Knotens, oder null. */
    findParent(userId, linkId) {
        let found = null;
        this.walk(userId, ({ node, parent, index }) => {
            if (node.id === linkId) found = { parent, index, node };
        });
        return found;
    }

    /**
     * Read-only Baum-Walk: fn({ node, parent, depth, index }).
     * Rückgabe 'stop' bricht ab.
     */
    walk(userId, fn) {
        const file = this.load(userId);
        const visit = (node, parent, depth, index) => {
            if (fn({ node, parent, depth, index }) === 'stop') return false;
            for (let i = 0; i < (node.children?.length ?? 0); i++) {
                if (visit(node.children[i], node, depth + 1, i) === false) return false;
            }
            return true;
        };
        file.links.forEach((link, i) => visit(link, null, 1, i));
    }

    /** Löscht die Datei (ENOENT toleriert). */
    async remove(userId) {
        const filePath = this.filePathFor(userId);
        try {
            unlinkSync(filePath);
        } catch (err) {
            if (err.code !== 'ENOENT') throw err;
        }
    }

    _writeFile(filePath, content) {
        mkdirSync(path.dirname(filePath), { recursive: true });
        atomicWriteFile(filePath, content);
    }
}

export { UserFileStore };
