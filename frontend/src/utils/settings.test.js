import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FORM_STATE,
  isHttpUrl,
  mergeSettingsSnapshot,
  toMePayload,
  toPutPayload,
} from './settings.js';

test('mergeSettingsSnapshot fills defaults for an empty snapshot', () => {
  const state = mergeSettingsSnapshot({});
  assert.deepEqual(state, DEFAULT_FORM_STATE);
});

test('mergeSettingsSnapshot prefers snapshot values over fallback', () => {
  const state = mergeSettingsSnapshot(
    {
      server: { port: 8080, debug: false, publicPath: '/app/' },
      health: { enabled: false, intervalSec: 15, timeoutMs: 5000, concurrency: 4 },
      limits: { maxDepth: 6, maxEntries: 200, maxUsers: 10 },
    },
    {
      server: { port: 1, debug: true, publicPath: '/x' },
      health: { enabled: true, intervalSec: 99, timeoutMs: 99, concurrency: 99 },
      limits: { maxDepth: 99, maxEntries: 99, maxUsers: 99 },
    }
  );
  assert.equal(state.server.port, 8080);
  assert.equal(state.server.debug, false);
  assert.equal(state.server.publicPath, '/app/');
  assert.equal(state.health.enabled, false);
  assert.equal(state.health.intervalSec, 15);
  assert.equal(state.health.timeoutMs, 5000);
  assert.equal(state.health.concurrency, 4);
  assert.equal(state.limits.maxDepth, 6);
  assert.equal(state.limits.maxEntries, 200);
  assert.equal(state.limits.maxUsers, 10);
});

test('mergeSettingsSnapshot falls back to previous state for missing/invalid values', () => {
  const state = mergeSettingsSnapshot(
    {
      server: { port: 'not-a-number', publicPath: 'missing-slash' },
      health: { intervalSec: 0 },
    },
    {
      server: { port: 4000, debug: false, publicPath: '/stale' },
      health: { intervalSec: 45 },
      limits: { maxUsers: 42 },
    }
  );
  assert.equal(state.server.port, 4000);
  assert.equal(state.server.debug, false);
  assert.equal(state.server.publicPath, '/stale');
  assert.equal(state.health.intervalSec, 45);
  assert.equal(state.limits.maxUsers, 42);
});

test('mergeSettingsSnapshot never mutates its inputs', () => {
  const snapshot = { server: { port: 1234 } };
  const fallback = { limits: { maxDepth: 7 } };
  mergeSettingsSnapshot(snapshot, fallback);
  assert.deepEqual(snapshot, { server: { port: 1234 } });
  assert.deepEqual(fallback, { limits: { maxDepth: 7 } });
});

test('toPutPayload sends only non-env-locked runtime-editable fields', () => {
  const form = {
    server: { port: 9999, debug: false, publicPath: '/home/' },
    health: { enabled: false, intervalSec: 12, timeoutMs: null, concurrency: 3 },
    limits: { maxDepth: 5, maxEntries: 100, maxUsers: 20 },
  };
  const envLocked = {
    server: { port: 'SERVER_PORT', debug: 'SERVER_DEBUG' },
    health: { intervalSec: 'HEALTH_INTERVAL_SEC' },
    limits: {},
  };
  const payload = toPutPayload(form, envLocked);
  // timeoutMs was invalid (null) → excluded entirely
  assert.deepEqual(payload, {
    server: { publicPath: '/home/' },
    health: { enabled: false, concurrency: 3 },
    limits: { maxDepth: 5, maxEntries: 100, maxUsers: 20 },
  });
});

test('toPutPayload omits health fields when all health keys are env-locked', () => {
  const form = {
    server: { publicPath: '/' },
    health: { enabled: true, intervalSec: 30, timeoutMs: 10000, concurrency: 8 },
    limits: { maxDepth: 4, maxEntries: 500, maxUsers: 50 },
  };
  const envLocked = {
    health: { enabled: 'HEALTH_ENABLED', intervalSec: 'HEALTH_INTERVAL_SEC', timeoutMs: 'HEALTH_TIMEOUT_MS', concurrency: 'HEALTH_CONCURRENCY' },
  };
  const payload = toPutPayload(form, envLocked);
  assert.deepEqual(payload, {
    server: { publicPath: '/' },
    limits: { maxDepth: 4, maxEntries: 500, maxUsers: 50 },
  });
});

test('toPutPayload drops invalid numerics and empty publicPath', () => {
  const payload = toPutPayload({
    server: { publicPath: 'no-slash' },
    health: { intervalSec: -5, concurrency: 0 },
    limits: { maxDepth: 'nope' },
  });
  assert.deepEqual(payload, {});
});

test('toMePayload maps and normalizes user form state', () => {
  const payload = toMePayload({
    name: '  Alice  ',
    avatar: '  box  ',
    backgroundImage: ' https://img.example/bg.png ',
    radius: 17,
    primaryColor: '#AABBCC',
    secondaryColor: '#60a5fa',
  });
  assert.deepEqual(payload, {
    name: 'Alice',
    avatar: 'box',
    backgroundImage: 'https://img.example/bg.png',
    radius: 17,
    primaryColor: '#aabbcc',
    secondaryColor: '#60a5fa',
  });
});

test('toMePayload omits empty name, invalid radius and bad colors', () => {
  const payload = toMePayload({
    name: '   ',
    avatar: '',
    backgroundImage: '',
    radius: 31,
    primaryColor: 'red',
    secondaryColor: '#12345',
  });
  assert.deepEqual(payload, { avatar: '', backgroundImage: '' });
});

test('toMePayload truncates name at 64 chars', () => {
  const payload = toMePayload({ name: 'x'.repeat(200) });
  assert.equal(payload.name.length, 64);
});

test('isHttpUrl accepts http/https and rejects other protocols', () => {
  assert.equal(isHttpUrl('http://a.example'), true);
  assert.equal(isHttpUrl('https://a.example/x?y=1'), true);
  assert.equal(isHttpUrl('ftp://a.example'), false);
  assert.equal(isHttpUrl('javascript:alert(1)'), false);
  assert.equal(isHttpUrl('not a url'), false);
  assert.equal(isHttpUrl(''), false);
  assert.equal(isHttpUrl(null), false);
});
