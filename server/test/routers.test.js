import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeTempDir, createTestApp, api } from './helpers.js';

async function newApp(env = {}) {
    const tmp = makeTempDir();
    const app = await createTestApp(tmp, { env });
    return { tmp, app };
}

// ── health ───────────────────────────────────────────────────────────────────

test('GET /api/health — aggregate shape', async () => {
    const { tmp, app } = await newApp();
    try {
        const res = await api(app, 'GET', '/api/health');
        assert.equal(res.status, 200);
        assert.equal(res.body.alive, true);
        assert.equal(typeof res.body.uptimeSec, 'number');
        assert.equal(typeof res.body.version, 'string');
        assert.equal(res.body.watchedUsers, 0);
        assert.equal(res.body.links, 0);
        assert.deepEqual(res.body.health, { enabled: true, intervalSec: 30, concurrency: 8 });
    } finally {
        await app.shutdown();
    }
});

// ── links CRUD ───────────────────────────────────────────────────────────────

test('links: POST create root → 201; GET → 200; unauthorized → 401', async () => {
    const { tmp, app } = await newApp();
    try {
        const adminId = app.initialUserId;

        // 401 without X-User-Id
        const unauth = await api(app, 'POST', '/api/links', { label: 'NoHeader' });
        assert.equal(unauth.status, 401);

        // create root
        const created = await api(app, 'POST', '/api/links', { label: 'Root', url: 'http://example.com/', icon: 'box' }, adminId);
        assert.equal(created.status, 201);
        assert.ok(created.body.id);
        assert.equal(created.body.label, 'Root');
        assert.equal(created.body.url, 'http://example.com/');

        // GET shows it
        const list = await api(app, 'GET', '/api/links', undefined, adminId);
        assert.equal(list.status, 200);
        assert.equal(list.body.length, 1);
        assert.equal(list.body[0].id, created.body.id);

        // validation: missing label
        const bad = await api(app, 'POST', '/api/links', { url: 'http://example.com/' }, adminId);
        assert.equal(bad.status, 400);

        // validation: invalid url
        const badUrl = await api(app, 'POST', '/api/links', { label: 'X', url: 'ftp://nope' }, adminId);
        assert.equal(badUrl.status, 400);
    } finally {
        await app.shutdown();
    }
});

test('links: POST child → 201; PUT partial → 200; DELETE → 204; reorder → 200', async () => {
    const { tmp, app } = await newApp();
    try {
        const adminId = app.initialUserId;
        const root = await api(app, 'POST', '/api/links', { label: 'Root', url: 'http://example.com/' }, adminId);
        const rootId = root.body.id;

        // child
        const child = await api(app, 'POST', `/api/links/${rootId}/children`, { label: 'Child', url: 'http://example.com/child' }, adminId);
        assert.equal(child.status, 201);
        assert.ok(child.body.id);
        assert.equal(child.body.label, 'Child');

        const list = await api(app, 'GET', '/api/links', undefined, adminId);
        assert.equal(list.body[0].children.length, 1);
        assert.equal(list.body[0].children[0].id, child.body.id);

        // unknown parent → 404
        const orphan = await api(app, 'POST', '/api/links/00000000-0000-4000-8000-000000000000/children', { label: 'X' }, adminId);
        assert.equal(orphan.status, 404);

        // PUT update label
        const updated = await api(app, 'PUT', `/api/links/${child.body.id}`, { label: 'Child2' }, adminId);
        assert.equal(updated.status, 200);
        assert.equal(updated.body.label, 'Child2');
        assert.equal(updated.body.id, child.body.id);

        // PUT unknown link → 404
        const missing = await api(app, 'PUT', '/api/links/00000000-0000-4000-8000-000000000000', { label: 'X' }, adminId);
        assert.equal(missing.status, 404);

        // PUT expanded toggle
        const rex = await api(app, 'PUT', `/api/links/${rootId}`, { expanded: true }, adminId);
        assert.equal(rex.status, 200);
        assert.equal(rex.body.expanded, true);

        // DELETE child → 204
        const del = await api(app, 'DELETE', `/api/links/${child.body.id}`, undefined, adminId);
        assert.equal(del.status, 204);
        const listAfter = await api(app, 'GET', '/api/links', undefined, adminId);
        assert.equal(listAfter.body[0].children.length, 0);

        // reorder: swap order (simulate by re-creating order via reorder with single root)
        const root2 = await api(app, 'POST', '/api/links', { label: 'Root2' }, adminId);
        const items = [
            { id: root2.body.id, label: 'Root2' },
            { id: rootId, label: 'Root' }
        ];
        const reorder = await api(app, 'POST', '/api/links/reorder', { items }, adminId);
        assert.equal(reorder.status, 200);
        assert.equal(reorder.body.ok, true);

        const listReordered = await api(app, 'GET', '/api/links', undefined, adminId);
        assert.equal(listReordered.body[0].label, 'Root2');
        assert.equal(listReordered.body[1].label, 'Root');

        // DELETE unknown → 404
        const delMissing = await api(app, 'DELETE', '/api/links/00000000-0000-4000-8000-000000000000', undefined, adminId);
        assert.equal(delMissing.status, 404);
    } finally {
        await app.shutdown();
    }
});

// ── users router ─────────────────────────────────────────────────────────────

test('users: GET picker (no-hash public, admin sees hash, isCreator)', async () => {
    const { tmp, app } = await newApp();
    try {
        const adminId = app.initialUserId;
        const created = await api(app, 'POST', '/api/users', { name: 'Alice' }, adminId);
        assert.equal(created.status, 201);
        const aliceId = created.body.id;
        assert.ok(created.body.hash, 'admin sieht hash');

        // public (no header)
        const pub = await api(app, 'GET', '/api/users');
        assert.equal(pub.status, 200);
        for (const entry of pub.body) assert.equal(entry.hash, undefined);
        const alicePub = pub.body.find(u => u.id === aliceId);
        assert.equal(alicePub.name, 'Alice');
        assert.equal(alicePub.isCreator, false, 'öffentlich: isCreator = false (kein Actor)');

        // admin sees hash
        const adminView = await api(app, 'GET', '/api/users', undefined, adminId);
        const aliceAdmin = adminView.body.find(u => u.id === aliceId);
        assert.equal(typeof aliceAdmin.hash, 'string');
        assert.equal(aliceAdmin.isCreator, true);

        // non-admin viewer sees no hash, isCreator reflects themselves
        const aliceView = await api(app, 'GET', '/api/users', undefined, aliceId);
        const adminRow = aliceView.body.find(u => u.id === adminId);
        assert.equal(adminRow.hash, undefined);
        assert.equal(adminRow.isCreator, false, 'Admin created Alice, not created by Alice');
    } finally {
        await app.shutdown();
    }
});

test('users: POST admin-only (403), DELETE rules (204/409 initial/403 foreign), PUT admin-toggle + 409 initial demote', async () => {
    const { tmp, app } = await newApp();
    try {
        const adminId = app.initialUserId;
        const created = await api(app, 'POST', '/api/users', { name: 'Alice' }, adminId);
        const aliceId = created.body.id;

        // POST: non-admin → 403
        const nonAdminPost = await api(app, 'POST', '/api/users', { name: 'Bob' }, aliceId);
        assert.equal(nonAdminPost.status, 403);

        // POST: no header → 401
        const noHeader = await api(app, 'POST', '/api/users', { name: 'Bob' });
        assert.equal(noHeader.status, 401);

        // PUT: non-admin actor → 403
        const nonAdminPut = await api(app, 'PUT', `/api/users/${aliceId}`, { isAdmin: true }, aliceId);
        assert.equal(nonAdminPut.status, 403);

        // PUT: admin toggle alice → 200
        const adminPut = await api(app, 'PUT', `/api/users/${aliceId}`, { isAdmin: true }, adminId);
        assert.equal(adminPut.status, 200);
        assert.equal(adminPut.body.isAdmin, true);

        // PUT: initial user demote → 409
        const initialPut = await api(app, 'PUT', `/api/users/${adminId}`, { isAdmin: false }, adminId);
        assert.equal(initialPut.status, 409);

        // DELETE: foreign (not created by actor) → 403 — admin created alice; alice (nicht Ersteller) fremd
        const foreignDel = await api(app, 'DELETE', `/api/users/${aliceId}`, undefined, aliceId);
        assert.equal(foreignDel.status, 403);

        // DELETE: initial user → 409
        const initialDel = await api(app, 'DELETE', `/api/users/${adminId}`, undefined, adminId);
        assert.equal(initialDel.status, 409);

        // DELETE: creator (admin) can delete alice → 204
        const creatorDel = await api(app, 'DELETE', `/api/users/${aliceId}`, undefined, adminId);
        assert.equal(creatorDel.status, 204);

        // alice file gone + registry updated
        const after = await api(app, 'GET', '/api/users', undefined, adminId);
        assert.equal(after.body.find(u => u.id === aliceId), undefined);

        // DELETE unknown → 404
        const unknownDel = await api(app, 'DELETE', '/api/users/00000000-0000-4000-8000-000000000000', undefined, adminId);
        assert.equal(unknownDel.status, 404);
    } finally {
        await app.shutdown();
    }
});

// ── settings router ──────────────────────────────────────────────────────────

test('settings: GET 200 (env-locks + paths), PUT non-admin → 403, PUT admin → 200 applied', async () => {
    const { tmp, app } = await newApp();
    try {
        const adminId = app.initialUserId;
        const get = await api(app, 'GET', '/api/settings');
        assert.equal(get.status, 200);
        assert.equal(get.body.server.port, 3100);
        assert.equal(get.body.health.intervalSec, 30);
        assert.ok(get.body.paths.configFile.value);
        assert.ok(get.body.paths.usersFile.value);
        assert.ok(get.body.paths.userFolder.value);

        const created = await api(app, 'POST', '/api/users', { name: 'Alice' }, adminId);
        const aliceId = created.body.id;

        // no header → 401
        const noHeader = await api(app, 'PUT', '/api/settings', { health: { intervalSec: 45 } });
        assert.equal(noHeader.status, 401);

        // non-admin → 403
        const nonAdminPut = await api(app, 'PUT', '/api/settings', { health: { intervalSec: 45 } }, aliceId);
        assert.equal(nonAdminPut.status, 403);

        // admin applies
        const adminPut = await api(app, 'PUT', '/api/settings', { health: { intervalSec: 45 } }, adminId);
        assert.equal(adminPut.status, 200);
        assert.deepEqual(adminPut.body.applied, ['health.intervalSec']);
        assert.deepEqual(adminPut.body.restartRequired, []);

        // health.intervalSec now 45
        const get2 = await api(app, 'GET', '/api/settings');
        assert.equal(get2.body.health.intervalSec, 45);

        // unknown path update is silently ignored (paths stripped)
        const pathsPut = await api(app, 'PUT', '/api/settings', { paths: { userFolder: '/nope' } }, adminId);
        assert.equal(pathsPut.status, 200);
        assert.equal(pathsPut.body.applied.length, 0);
    } finally {
        await app.shutdown();
    }
});

// ── user (me) router ─────────────────────────────────────────────────────────

test('me: GET 200 (settings snapshot), PUT partial merge → 200, 400 invalid', async () => {
    const { tmp, app } = await newApp();
    try {
        const adminId = app.initialUserId;

        const get = await api(app, 'GET', '/api/me', undefined, adminId);
        assert.equal(get.status, 200);
        assert.equal(get.body.id, adminId);
        assert.equal(get.body.name, 'Admin');
        assert.equal(get.body.isAdmin, true);
        assert.equal(get.body.settings.name, 'Admin');
        assert.deepEqual(get.body.links, []);

        // no header → 401
        const unauth = await api(app, 'GET', '/api/me');
        assert.equal(unauth.status, 401);

        // PUT partial merge
        const put = await api(app, 'PUT', '/api/me', { name: 'Renamed', radius: 15, primaryColor: '#ff0000' }, adminId);
        assert.equal(put.status, 200);
        assert.equal(put.body.settings.name, 'Renamed');
        assert.equal(put.body.settings.radius, 15);
        assert.equal(put.body.settings.primaryColor, '#ff0000');
        assert.equal(put.body.settings.secondaryColor, '#60a5fa', 'untouched');

        const get2 = await api(app, 'GET', '/api/me', undefined, adminId);
        assert.equal(get2.body.settings.name, 'Renamed');
        assert.equal(get2.body.settings.radius, 15);

        // PUT invalid radius → 400
        const invalid = await api(app, 'PUT', '/api/me', { radius: 99 }, adminId);
        assert.equal(invalid.status, 400);

        // PUT non-string color → 400
        const badColor = await api(app, 'PUT', '/api/me', { primaryColor: 'red' }, adminId);
        assert.equal(badColor.status, 400);

        // PUT empty body → 400
        const empty = await api(app, 'PUT', '/api/me', {}, adminId);
        assert.equal(empty.status, 400);
    } finally {
        await app.shutdown();
    }
});
