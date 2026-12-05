import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { makeTempDir, createTestApp, api } from './helpers.js';

const SLEEP = (ms) => new Promise(r => setTimeout(r, ms));

function connect(app, userId) {
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${app.port}/links?user=${encodeURIComponent(userId)}`);
        const messages = [];
        const waiters = [];

        ws.on('message', (raw) => {
            let frame;
            try { frame = JSON.parse(raw.toString()); } catch { return; }
            messages.push(frame);
            flush();
        });

        function flush() {
            for (let i = waiters.length - 1; i >= 0; i--) {
                const w = waiters[i];
                const hit = messages.find(f => w.predicate(f));
                if (hit) {
                    clearTimeout(w.timer);
                    w.resolve(hit);
                    waiters.splice(i, 1);
                }
            }
        }

        const waitFor = (predicate, timeoutMs = 10000) => {
            const hit = messages.find(f => predicate(f));
            if (hit) return Promise.resolve(hit);
            return new Promise((resolve, reject) => {
                const timer = setTimeout(() => {
                    const idx = waiters.findIndex(w => w.timer === timer);
                    if (idx >= 0) waiters.splice(idx, 1);
                    reject(new Error('frame timeout'));
                }, timeoutMs);
                waiters.push({ predicate, resolve, timer });
                flush();
            });
        };

        const timeout = setTimeout(() => { try { ws.terminate(); } catch {} reject(new Error('connect timeout')); }, 8000);
        ws.once('open', () => {
            clearTimeout(timeout);
            resolve({ ws, messages, waitFor });
        });
        ws.once('error', (err) => {
            clearTimeout(timeout);
            reject(err);
        });
    });
}

async function newApp(env = {}) {
    const tmp = makeTempDir();
    const app = await createTestApp(tmp, { env });
    return { tmp, app };
}

test('WS: snapshot on connect; health event arrives; links event on REST mutation; settings event on /api/me PUT', async () => {
    const { tmp, app } = await newApp({ HEALTH_INTERVAL_SEC: '1', HEALTH_TIMEOUT_MS: '500' });
    const wsRef = { ws: null };
    try {
        const adminId = app.initialUserId;

        // Link mit einer erreichbaren URL (der Test-Server selbst → 200 → up)
        const created = await api(app, 'POST', '/api/links', { label: 'HealthTarget', url: `${app.baseUrl}/api/health` }, adminId);
        assert.equal(created.status, 201);
        const linkId = created.body.id;

        const { ws, waitFor } = await connect(app, adminId);
        wsRef.ws = ws;

        // 1) Snapshot first frame
        const snapshot = await waitFor(f => f.type === 'snapshot', 5000);
        assert.equal(snapshot.data.userId, adminId);
        assert.equal(snapshot.data.settings.name, 'Admin');
        assert.equal(snapshot.data.links.length, 1);
        assert.ok(snapshot.data.health, 'health present');

        // 2) Health event arrives (intervalSec=1) — status up or down
        const healthFrame = await waitFor(f => f.type === 'health', 10000);
        assert.ok(healthFrame.data.health[linkId], `health for link ${linkId}`);
        const resolved = await waitFor(f => f.type === 'health' && f.data.health[linkId] && f.data.health[linkId].status !== 'unknown', 10000).catch(() => null);
        const finalStatus = resolved?.data?.health?.[linkId]?.status ?? healthFrame.data.health[linkId].status;
        assert.ok(['up', 'down', 'unknown'].includes(finalStatus), `status in: ${finalStatus}`);

        // 3) REST mutation → links event
        const updated = await api(app, 'PUT', `/api/links/${linkId}`, { label: 'HealthTarget2' }, adminId);
        assert.equal(updated.status, 200);
        const linksFrame = await waitFor(f => f.type === 'links', 5000);
        assert.equal(linksFrame.data.links[0].label, 'HealthTarget2');
        assert.ok(linksFrame.data.settings);
        assert.ok(linksFrame.data.health);

        // 4) /api/me PUT → settings event
        await api(app, 'PUT', '/api/me', { name: 'Renamed' }, adminId);
        const settingsFrame = await waitFor(f => f.type === 'settings', 5000);
        assert.equal(settingsFrame.data.settings.name, 'Renamed');
        assert.ok(settingsFrame.data.links);

        // small settle before terminate
        await SLEEP(250);
        try { ws.terminate(); } catch {}
    } finally {
        try { wsRef.ws?.terminate(); } catch {}
        await app.shutdown();
    }
});

test('WS: nested child links get health entries (regression: children were never checked)', async () => {
    const { tmp, app } = await newApp({ HEALTH_INTERVAL_SEC: '1', HEALTH_TIMEOUT_MS: '500' });
    const wsRef = { ws: null };
    try {
        const adminId = app.initialUserId;

        // Parent-Gruppe ohne URL
        const parent = await api(app, 'POST', '/api/links', { label: 'Group' }, adminId);
        assert.equal(parent.status, 201);
        const parentId = parent.body.id;

        // Verschachteltes Kind mit erreichbarer URL (Test-Server → 200 → up)
        const child = await api(app, 'POST', `/api/links/${parentId}/children`, { label: 'Child', url: `${app.baseUrl}/api/health` }, adminId);
        assert.equal(child.status, 201);
        const childId = child.body.id;

        const { ws, waitFor } = await connect(app, adminId);
        wsRef.ws = ws;

        // Snapshot enthält Parent + verschachteltes Kind
        const snapshot = await waitFor(f => f.type === 'snapshot', 5000);
        assert.equal(snapshot.data.links.length, 1);
        assert.equal(snapshot.data.links[0].children.length, 1);

        // Verschachteltes Kind bekommt einen aufgelösten Health-Status
        // (der Bug: children wurden nie geprüft → kein Health-Eintrag)
        const resolved = await waitFor(f => f.type === 'health' && f.data.health[childId] && f.data.health[childId].status !== 'unknown', 10000).catch(() => null);
        assert.ok(resolved, 'nested child link got a health entry');
        assert.ok(['up', 'down'].includes(resolved.data.health[childId].status));

        await SLEEP(250);
        try { ws.terminate(); } catch {}
    } finally {
        try { wsRef.ws?.terminate(); } catch {}
        await app.shutdown();
    }
});

test('WS: invalid user → close 4004', async () => {
    const { tmp, app } = await newApp();
    try {
        const ws = new WebSocket(`ws://127.0.0.1:${app.port}/links?user=${encodeURIComponent('00000000-0000-4000-8000-000000000000')}`);
        const close = await new Promise((resolve) => {
            ws.once('close', (code, reason) => resolve({ code, reason: reason?.toString?.() ?? '' }));
            ws.once('error', (err) => resolve({ code: 0, reason: err.message }));
        });
        assert.equal(close.code, 4004);
    } finally {
        await app.shutdown();
    }
});

test('WS: health service watch/unwatch lifecycle on first/last disconnect', async () => {
    const tmp = makeTempDir();
    const app = await createTestApp(tmp, { env: { HEALTH_INTERVAL_SEC: '1' } });
    try {
        const adminId = app.initialUserId;
        const { ws: ws1, waitFor: wait1 } = await connect(app, adminId);
        assert.ok(app.healthService.getWatchedUserCount() >= 1, 'watched after connect');
        const { ws: ws2 } = await connect(app, adminId);
        assert.equal(app.healthService.getWatchedUserCount(), 1, 'one loop set for two tabs');

        await wait1(f => f.type === 'snapshot', 5000);

        await new Promise(r => setTimeout(r, 100));
        ws1.terminate();
        ws2.terminate();
        await SLEEP(250);
        assert.equal(app.healthService.getWatchedUserCount(), 0, 'unwatched after last disconnect');
    } finally {
        await app.shutdown();
    }
});
