import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteFile } from '../utils/atomicWrite.js';
import { generateHash, fileNameFor } from '../utils/hash.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function httpError(status, code, message) {
    const err = new Error(message);
    err.status = status;
    err.code = code;
    return err;
}

function isValidEntry(entry) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
    if (typeof entry.id !== 'string' || !UUID_RE.test(entry.id)) return false;
    if (typeof entry.hash !== 'string' || entry.hash.length < 4) return false;
    if (typeof entry.isAdmin !== 'boolean') return false;
    if (entry.createdBy !== null && typeof entry.createdBy !== 'string') return false;
    if (typeof entry.createdAt !== 'string' || entry.createdAt.length === 0) return false;
    return true;
}

/**
 * UsersStore — Registry `data/users.json` (usersFile, config.resolvedPaths.usersFile).
 *
 * Design: keine In-Memory-Cache — jeder Aufruf liest die Datei frisch von Disk.
 * Writes sind atomar; bei Fehlern bleibt die alte Datei erhalten.
 */
class UsersStore {
    /**
     * @param {{ config: import('../Config.js').Config, logger?: import('../Logger.js').Logger, userFileStore?: import('./UserFileStore.js').UserFileStore }} [options]
     */
    constructor({ config, logger, userFileStore = null } = {}) {
        this.config = config;
        this.label = '[UsersStore]';
        this.logger = logger || { log: () => {}, error: () => {} };
        this.userFileStore = userFileStore;
        this.usersFile = config.resolvedPaths.usersFile;
    }

    setUserFileStore(store) {
        this.userFileStore = store;
    }

    /** Legt den User-Folder/usersFile sicher an; erzeugt fehlende users.json mit []. */
    init() {
        fs.mkdirSync(path.dirname(this.usersFile), { recursive: true });
        if (!fs.existsSync(this.usersFile)) {
            atomicWriteFile(this.usersFile, []);
            this.logger.log(this.label, `users.json angelegt: ${this.usersFile}`);
        }
        return this.load();
    }

    /**
     * Liest die Registry defensiv (fehlende/kaputte Datei → []; ungültige Einträge werden verworfen).
     * @returns {Array<object>}
     */
    load() {
        try {
            const raw = fs.readFileSync(this.usersFile, 'utf8');
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) {
                this.logger.error(this.label, 'users.json ist kein Array — leere Liste');
                return [];
            }
            const valid = [];
            for (const entry of parsed) {
                if (isValidEntry(entry)) valid.push(entry);
                else this.logger.error(this.label, 'ungültiger users.json-Eintrag verworfen', { entry });
            }
            return valid;
        } catch (err) {
            this.logger.error(this.label, 'users.json konnte nicht gelesen/parstiert werden', { error: err.message });
            return [];
        }
    }

    persist(users) {
        fs.mkdirSync(path.dirname(this.usersFile), { recursive: true });
        atomicWriteFile(this.usersFile, users);
    }

    /**
     * Legt einen Benutzer an (Registry + User-Datei).
     * @param {{ name: string, isAdmin?: boolean }} input
     * @param {string | null} [creatorId] - id des Erstellers (null = initialer Benutzer)
     * @returns {Promise<object>} { id, hash, isAdmin, createdBy, createdAt }
     */
    async create({ name, isAdmin = false } = {}, creatorId = null) {
        const trimmed = typeof name === 'string' ? name.trim() : '';
        if (trimmed.length === 0 || trimmed.length > 64) {
            throw httpError(400, 'invalid_name', 'name ist erforderlich (1–64 Zeichen)');
        }
        const users = this.load();
        const maxUsers = this.config.limits.maxUsers;
        if (users.length >= maxUsers) {
            throw httpError(409, 'max_users_reached', `Maximale Benutzerzahl (${maxUsers}) erreicht`);
        }
        const entry = {
            id: crypto.randomUUID(),
            hash: generateHash(),
            isAdmin: !!isAdmin,
            createdBy: creatorId ?? null,
            createdAt: new Date().toISOString()
        };
        if (this.userFileStore) {
            await this.userFileStore.ensureNewFile(entry, { name: trimmed });
        }
        users.push(entry);
        this.persist(users);
        this.logger.log(this.label, 'Benutzer angelegt', { id: entry.id, isAdmin: entry.isAdmin, createdBy: entry.createdBy });
        return entry;
    }

    /**
     * Löscht einen Benutzer — nur der Ersteller darf lösen (oder der initiale Benutzer: immer forbidden).
     * @param {string} id
     * @param {string} creatorId - id des Löschenden (actor)
     */
    async delete(id, creatorId) {
        const users = this.load();
        const idx = users.findIndex(u => u.id === id);
        if (idx === -1) throw httpError(404, 'not_found', 'Benutzer nicht gefunden');
        const entry = users[idx];
        if (entry.createdBy === null) {
            throw httpError(403, 'initial_user_protected', 'Initialen Benutzer ist nicht löschbar');
        }
        if (entry.createdBy !== creatorId) {
            throw httpError(403, 'forbidden', 'Nur der Ersteller darf einen Benutzer löschen');
        }
        if (this.userFileStore) {
            try {
                await this.userFileStore.remove(entry.id);
            } catch (err) {
                this.logger.error(this.label, 'User-Datei konnte nicht entfernt werden', { id, error: err.message });
            }
        }
        users.splice(idx, 1);
        this.persist(users);
        this.logger.log(this.label, 'Benutzer gelöscht', { id: entry.id });
        return { id: entry.id };
    }

    /**
     * Admin-only isAdmin-Toggle.
     * @param {string} id - Benutzer
     * @param {{ isAdmin: boolean }} patch
     * @param {string} actorId - der aufrufende (Admin) Benutzer
     */
    update(id, { isAdmin } = {}, actorId) {
        if (typeof isAdmin !== 'boolean') {
            throw httpError(400, 'invalid_patch', 'isAdmin muss ein Boolean sein');
        }
        const users = this.load();
        const entry = users.find(u => u.id === id);
        if (!entry) throw httpError(404, 'not_found', 'Benutzer nicht gefunden');
        const actor = users.find(u => u.id === actorId);
        if (!actor || !actor.isAdmin) {
            throw httpError(403, 'not_admin', 'Nur Admins dürfen isAdmin ändern');
        }
        entry.isAdmin = isAdmin;
        this.persist(users);
        this.logger.log(this.label, 'isAdmin geändert', { id, isAdmin, by: actorId });
        return entry;
    }

    /**
     * Gevalidierte Liste. `hash` nur für Admins (isAdmin-Flag des Aufrufers gesteuert).
     * @param {{ isAdmin?: boolean }} [options] - isAdmin=true → hash sichtbar
     */
    getAll({ isAdmin = false } = {}) {
        const users = this.load();
        return users.map(u => {
            if (isAdmin) return { ...u };
            return { id: u.id, isAdmin: u.isAdmin, createdBy: u.createdBy, createdAt: u.createdAt };
        });
    }

    /**
     * Picker-Liste (mit name/avatar aus der User-Datei).
     * hash nur für Admins. isCreator/isSelf relativ zum Aufrufer.
     * @param {string} actorId
     */
    getPickerList(actorId) {
        const users = this.load();
        const actor = users.find(u => u.id === actorId);
        const actorIsAdmin = !!actor?.isAdmin;
        return users.map(u => {
            const base = {
                id: u.id,
                isAdmin: u.isAdmin,
                createdBy: u.createdBy,
                createdAt: u.createdAt,
                isCreator: u.createdBy !== null && u.createdBy === actorId,
                isSelf: u.id === actorId,
                name: 'Unknown',
                avatar: ''
            };
            if (actorIsAdmin) base.hash = u.hash;
            if (this.userFileStore) {
                try {
                    const file = this.userFileStore.load(u.id);
                    if (file?.name) base.name = file.name;
                    if (file?.avatar) base.avatar = file.avatar;
                } catch (err) {
                    this.logger.error(this.label, 'User-Datei für Picker nicht lesbar', { id: u.id, error: err.message });
                }
            }
            return base;
        });
    }
}

export { UsersStore, UUID_RE, isValidEntry };
