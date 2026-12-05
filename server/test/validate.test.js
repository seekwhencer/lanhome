import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateLinks, validateUserSettings, sanitizeLinks, normalizeUserFile, defaultUserFile, ValidationError } from '../src/utils/validate.js';

const UUID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const UUID2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

test('valid link tree passes validation', () => {
    const links = [
        { id: UUID, label: 'Root', url: 'http://example.com', icon: 'box', expanded: true, children: [
            { id: UUID2, label: 'Child', children: [] }
        ] }
    ];
    const { valid, errors } = validateLinks(links, { maxDepth: 4, maxEntries: 10 });
    assert.equal(valid, true, errors.join('; '));
});

test('cycle detection: node referencing itself returns invalid', () => {
    const node = { id: UUID, label: 'A', children: [] };
    node.children.push(node);
    const { valid, errors } = validateLinks([node], { maxDepth: 4, maxEntries: 10 });
    assert.equal(valid, false);
    assert.ok(errors.some(e => /Zirkel|Vorfahre|cycle/i.test(e)), errors.join('; '));
});

test('depth limit is enforced', () => {
    const links = [{ id: UUID, label: 'A', children: [
        { id: UUID2, label: 'B', children: [{ id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', label: 'C', children: [{ id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', label: 'D' }] }] }
    ] }];
    const { valid } = validateLinks(links, { maxDepth: 3, maxEntries: 10 });
    assert.equal(valid, false);
});

test('maxEntries limit is enforced', () => {
    const links = [
        { id: UUID, label: '1' }, { id: UUID2, label: '2' }, { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', label: '3' }
    ];
    const { valid, errors } = validateLinks(links, { maxDepth: 4, maxEntries: 2 });
    assert.equal(valid, false);
    assert.ok(errors.some(e => /limit/i.test(e)));
});

test('links: label required; url must be http/https; icon string ≤ 64', () => {
    assert.equal(validateLinks([{ label: '' }], {}).valid, false);
    assert.equal(validateLinks([{ id: UUID, label: 'A', url: 'ftp://x' }], {}).valid, false);
    assert.equal(validateLinks([{ id: UUID, label: 'A', url: 'http://example.com/' + 'x'.repeat(2100) }], {}).valid, false);
    assert.equal(validateLinks([{ id: UUID, label: 'A', icon: 'x'.repeat(65) }], {}).valid, false);
});

test('unknown link fields are preserved (not rejected, not stripped)', () => {
    const links = [{ id: UUID, label: 'A', customField: 'kept' }];
    const { valid } = validateLinks(links, {});
    assert.equal(valid, true);
    const sanitized = sanitizeLinks(links);
    assert.equal(sanitized[0].customField, 'kept');
});

test('sanitizeLinks stamps uuids on nodes lacking id; keeps existing ids', () => {
    const links = [{ label: 'x' }, { id: UUID, label: 'y', children: [{ label: 'z' }] }];
    const sanitized = sanitizeLinks(links);
    assert.match(sanitized[0].id, /^[0-9a-f-]{36}$/);
    assert.equal(sanitized[1].id, UUID);
    assert.equal(sanitized[1].children[0].id !== UUID, true);
    assert.match(sanitized[1].children[0].id, /^[0-9a-f-]{36}$/);
});

test('normalizeUserFile merges defaults and preserves unknown fields', () => {
    const normalized = normalizeUserFile({ id: UUID, name: 'Admin', custom: 'keep' });
    assert.equal(normalized.avatar, '');
    assert.equal(normalized.radius, 10);
    assert.equal(normalized.primaryColor, '#3b82f6');
    assert.equal(normalized.secondaryColor, '#60a5fa');
    assert.deepEqual(normalized.links, []);
    assert.equal(normalized.custom, 'keep');
});

test('defaultUserFile creates a complete default object', () => {
    const f = defaultUserFile({ id: UUID, name: 'Admin' });
    assert.equal(f.id, UUID);
    assert.equal(f.name, 'Admin');
    assert.deepEqual(f.links, []);
});

test('user settings: valid object passes', () => {
    const { valid, errors } = validateUserSettings({
        id: UUID, name: 'Admin', avatar: 'box', radius: 12,
        primaryColor: '#3b82f6', secondaryColor: '#60a5fa',
        backgroundImage: 'https://example.com/bg.jpg', links: [{ id: UUID2, label: 'A' }]
    }, { maxDepth: 4, maxEntries: 10 });
    assert.equal(valid, true, errors.join('; '));
});

test('user settings: missing/invalid fields are rejected', () => {
    assert.equal(validateUserSettings({ id: UUID, name: '' }, {}).valid, false, 'empty name');
    assert.equal(validateUserSettings({ id: 'not-uuid', name: 'A' }, {}).valid, false, 'invalid id');
    assert.equal(validateUserSettings({ id: UUID, name: 'A', radius: 31 }, {}).valid, false, 'radius > 30');
    assert.equal(validateUserSettings({ id: UUID, name: 'A', radius: 2.5 }, {}).valid, false, 'non-int radius');
    assert.equal(validateUserSettings({ id: UUID, name: 'A', primaryColor: 'blue' }, {}).valid, false, 'bad color');
    assert.equal(validateUserSettings({ id: UUID, name: 'A', backgroundImage: 'ftp://x' }, {}).valid, false, 'non-http backgroundImage');
    assert.equal(validateUserSettings({ id: UUID, name: 'A', links: 'not-array' }, {}).valid, false);
    assert.equal(validateUserSettings({ id: UUID, name: 'A', avatar: 'httpfoo' }, {}).valid, false, 'icon starting with http');
    assert.equal(validateUserSettings({ id: UUID, name: 'A', avatar: 'https://' }, {}).valid, false, 'bad avatar url');
});

test('user settings: avatar icon-name valid; http/https URL valid', () => {
    assert.equal(validateUserSettings({ id: UUID, name: 'A', avatar: 'box' }, {}).valid, true);
    assert.equal(validateUserSettings({ id: UUID, name: 'A', avatar: 'https://example.com/a.svg' }, {}).valid, true);
    assert.equal(validateUserSettings({ id: UUID, name: 'A', avatar: '' }, {}).valid, true);
});

test('ValidationError is structured (errors list, status, code)', () => {
    try {
        validateUserSettings({ id: 'x', name: '' }, {}); // returns invalid, does not throw
        throw new ValidationError(['e1', 'e2']);
    } catch (err) {
        assert.ok(err instanceof Error);
        assert.equal(err.status, 400);
        assert.equal(err.code, 'validation_error');
        assert.deepEqual(err.errors, ['e1', 'e2']);
    }
});
