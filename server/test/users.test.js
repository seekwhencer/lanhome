import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Config } from '../src/Config.js';
import { fileNameFor } from '../src/utils/hash.js';

const silentLogger = { log() {}, error() {} };

function makeEnv(tmp) {
    return {
        HOME_CONFIG_PATH: path.join(tmp, 'config.json'),
        HOME_USERS_PATH: path.join(tmp, 'users.json'),
        HOME_USER_FOLDER: path.join(tmp, 'userfolder'),
        HOME_INITIAL_USER_NAME: 'Admin',
        SERVER_DEBUG: 'false'
    };
}

function makeTempDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'home-users-test-'));
}

async function bootstrapEnv({ env, logger } = {}) {
    const config = new Config(env);
    return config.bootstrapEnv({ logger });
}

function parseUsersJson(tmp) {
    return JSON.parse(fs.readFileSync(path.join(tmp, 'users.json'), 'utf8'));
}

let tmp;

beforeEach(() => { tmp = makeTempDir(); });
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

test('first bootstrap creates users.json and initial admin user', async () => {
    const { usersStore, userFileStore, initialUserCreated } = await bootstrapEnv({ env: makeEnv(tmp), logger: silentLogger });
    assert.equal(initialUserCreated, true);

    const users = parseUsersJson(tmp);
    assert.equal(users.length, 1);
    const initial = users[0];
    assert.ok(UUID_RE.test(initial.id), 'id ist UUID');
    assert.equal(initial.hash.length, 16, 'hash ist 16 Zeichen');
    assert.equal(initial.isAdmin, true);
    assert.equal(initial.createdBy, null);
    assert.ok(initial.createdAt.length > 0);

    // User-Datei existiert mit Default-Settings, links: []
    const userFile = path.join(tmp, 'userfolder', fileNameFor(initial.hash));
    assert.ok(fs.existsSync(userFile), 'User-Datei existiert');
    const fileContent = JSON.parse(fs.readFileSync(userFile, 'utf8'));
    assert.equal(fileContent.id, initial.id);
    assert.equal(fileContent.name, 'Admin');
    assert.deepEqual(fileContent.links, []);
    assert.equal(fileContent.radius, 10);

    // Store-Sicht
    const loaded = usersStore.load();
    assert.equal(loaded.length, 1);
    const file = userFileStore.load(initial.id);
    assert.equal(file.name, 'Admin');
});

test('bootstrap is idempotent (second start does NOT duplicate initial user)', async () => {
    const env = makeEnv(tmp);
    const first = await bootstrapEnv({ env, logger: silentLogger });
    const second = await bootstrapEnv({ env, logger: silentLogger });

    assert.equal(first.initialUserCreated, true);
    assert.equal(second.initialUserCreated, false);

    const users = parseUsersJson(tmp);
    assert.equal(users.length, 1);
    assert.equal(users[0].id, first.usersStore.load()[0].id);
});

test('users.json roundtrip: create persists entry and user file', async () => {
    const { usersStore, userFileStore } = await bootstrapEnv({ env: makeEnv(tmp), logger: silentLogger });
    const admin = usersStore.load()[0];

    const alice = await usersStore.create({ name: 'Alice', isAdmin: false }, admin.id);

    assert.ok(UUID_RE.test(alice.id));
    assert.equal(alice.isAdmin, false);
    assert.equal(alice.createdBy, admin.id);
    assert.equal(alice.hash.length, 16);

    const users = parseUsersJson(tmp);
    assert.equal(users.length, 2);
    assert.deepEqual(users.map(u => u.id).sort(), [alice.id, admin.id].sort());

    const file = path.join(tmp, 'userfolder', fileNameFor(alice.hash));
    assert.ok(fs.existsSync(file));
    const fileContent = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(fileContent.name, 'Alice');
    assert.deepEqual(fileContent.links, []);
    assert.equal(fileContent.id, alice.id);

    const fromStore = userFileStore.load(alice.id);
    assert.equal(fromStore.name, 'Alice');
});

test('delete rule: creator can delete, other user forbidden (403), initial user always forbidden', async () => {
    const { usersStore } = await bootstrapEnv({ env: makeEnv(tmp), logger: silentLogger });
    const admin = usersStore.load()[0];
    const alice = await usersStore.create({ name: 'Alice' }, admin.id);

    // fremder User darf nicht löschen
    await assert.rejects(
        () => usersStore.delete(alice.id, 'wrong-creator-id'),
        (err) => {
            assert.equal(err.status, 403);
            assert.equal(err.code, 'forbidden');
            return true;
        }
    );

    // initialer Benutzer ist nie löschbar
    await assert.rejects(
        () => usersStore.delete(admin.id, admin.id),
        (err) => {
            assert.equal(err.status, 403);
            assert.equal(err.code, 'initial_user_protected');
            return true;
        }
    );

    // Ersteller darf löschen
    await usersStore.delete(alice.id, admin.id);
    const after = parseUsersJson(tmp);
    assert.equal(after.length, 1);
    assert.equal(after[0].id, admin.id);

    // User-Datei entfernt
    const aliceFile = path.join(tmp, 'userfolder', fileNameFor(alice.hash));
    assert.equal(fs.existsSync(aliceFile), false);
});

test('update isAdmin: admin-only; non-admin actor rejected with 403', async () => {
    const { usersStore } = await bootstrapEnv({ env: makeEnv(tmp), logger: silentLogger });
    const admin = usersStore.load()[0];
    const alice = await usersStore.create({ name: 'Alice' }, admin.id);

    // Nicht-Admin-Actor → 403
    await assert.rejects(
        async () => { usersStore.update(alice.id, { isAdmin: true }, alice.id); },
        (err) => { assert.equal(err.status, 403); return true; }
    );

    // Admin-Actor → ok
    const updated = usersStore.update(alice.id, { isAdmin: true }, admin.id);
    assert.equal(updated.isAdmin, true);
    assert.equal(parseUsersJson(tmp).find(u => u.id === alice.id).isAdmin, true);

    // Bogus-Patch → 400
    await assert.rejects(
        async () => { usersStore.update(alice.id, {}, admin.id); },
        (err) => { assert.equal(err.status, 400); return true; }
    );
});

test('getAll strips hash for non-admin; picker list includes name/avatar, admin sees hash', async () => {
    const { usersStore } = await bootstrapEnv({ env: makeEnv(tmp), logger: silentLogger });
    const admin = usersStore.load()[0];
    const alice = await usersStore.create({ name: 'Alice' }, admin.id);

    const nonAdminList = usersStore.getAll({ isAdmin: false });
    for (const entry of nonAdminList) assert.equal(entry.hash, undefined, 'kein hash für Non-Admin');

    const adminList = usersStore.getAll({ isAdmin: true });
    for (const entry of adminList) assert.equal(typeof entry.hash, 'string', 'hash für Admin');

    const pickerNonAdmin = usersStore.getPickerList(alice.id);
    const aliceRow = pickerNonAdmin.find(r => r.id === alice.id);
    assert.equal(aliceRow.name, 'Alice');
    assert.equal(aliceRow.isSelf, true);
    assert.equal(aliceRow.hash, undefined);

    const pickerAdmin = usersStore.getPickerList(admin.id);
    const adminRow = pickerAdmin.find(r => r.id === admin.id);
    assert.equal(typeof adminRow.hash, 'string');
    const aliceRowAdmin = pickerAdmin.find(r => r.id === alice.id);
    assert.equal(aliceRowAdmin.isCreator, true, 'Alice wurde von Admin erstellt → isCreator');
});

test('corrupt user file → error-log + default object (never crashes)', async () => {
    const { usersStore, userFileStore } = await bootstrapEnv({ env: makeEnv(tmp), logger: silentLogger });
    const admin = usersStore.load()[0];
    const userFile = path.join(tmp, 'userfolder', fileNameFor(admin.hash));
    fs.writeFileSync(userFile, '{ "name": BROKEN', 'utf8');

    const loaded = userFileStore.load(admin.id);
    assert.equal(loaded.id, admin.id);
    assert.equal(loaded.name, 'Unknown');
    assert.deepEqual(loaded.links, []);

    // No crash, registry unaffected
    assert.equal(usersStore.load().length, 1);
});

test('users.json with garbage falls back to empty list (no crash)', async () => {
    const { usersStore } = await bootstrapEnv({ env: makeEnv(tmp), logger: silentLogger });
    fs.writeFileSync(path.join(tmp, 'users.json'), 'not json at all', 'utf8');
    assert.deepEqual(usersStore.load(), []);
});

test('delete drops user-file removal failure does not crash registry delete', async () => {
    const { usersStore, userFileStore } = await bootstrapEnv({ env: makeEnv(tmp), logger: silentLogger });
    const admin = usersStore.load()[0];
    const alice = await usersStore.create({ name: 'Alice' }, admin.id);

    // UserFileStore-Fehler (remove wirft) → delete soll trotzdem erfolgreich sein
    const orig = userFileStore.remove.bind(userFileStore);
    userFileStore.remove = async () => { throw new Error('boom'); };
    try {
        await usersStore.delete(alice.id, admin.id);
    } finally {
        userFileStore.remove = orig;
    }

    assert.equal(parseUsersJson(tmp).length, 1);
});
