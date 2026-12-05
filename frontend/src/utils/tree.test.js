import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyReorder,
  addChildNode,
  countChildren,
  countDescendants,
  countNodes,
  cloneTree,
  flattenTree,
  findNode,
  findParent,
  getDepth,
  getMaxDepth,
  reorderByIds,
  removeNode,
  updateNode,
} from './tree.js';

function sampleTree() {
  return [
    {
      id: 'a',
      label: 'A',
      url: 'https://a.example',
      icon: 'box',
      children: [
        { id: 'a1', label: 'A1', children: [] },
        { id: 'a2', label: 'A2', expanded: false, children: [
          { id: 'a2a', label: 'A2a', children: [] },
        ] },
      ],
    },
    { id: 'b', label: 'B', children: [] },
    { id: 'c', label: 'C', children: [] },
  ];
}

test('flattenTree produces depth/parentId/index for every node', () => {
  const flat = flattenTree(sampleTree());
  assert.equal(flat.length, 6);
  const byId = Object.fromEntries(flat.map((e) => [e.node.id, e]));
  assert.deepEqual({ depth: byId.a.depth, parentId: byId.a.parentId, index: byId.a.index }, { depth: 0, parentId: null, index: 0 });
  assert.deepEqual({ depth: byId.a1.depth, parentId: byId.a1.parentId }, { depth: 1, parentId: 'a' });
  assert.equal(byId.a2a.depth, 2);
  assert.equal(byId.b.index, 1);
});

test('findNode finds nested nodes and returns null for unknown ids', () => {
  const tree = sampleTree();
  assert.equal(findNode(tree, 'a2a')?.label, 'A2a');
  assert.equal(findNode(tree, 'missing'), null);
});

test('findParent reports correct parent and index', () => {
  const tree = sampleTree();
  const top = findParent(tree, 'b');
  assert.equal(top.parentId, null);
  assert.equal(top.index, 1);
  const nested = findParent(tree, 'a2a');
  assert.equal(nested.parentId, 'a2');
  assert.equal(nested.index, 0);
  assert.equal(findParent(tree, 'missing'), null);
});

test('getDepth / getMaxDepth / countNodes / countChildren', () => {
  const tree = sampleTree();
  assert.equal(getDepth(tree, 'a2a'), 2);
  assert.equal(getDepth(tree, 'missing'), null);
  assert.equal(getMaxDepth(tree), 2);
  assert.equal(countNodes(tree), 6);
  assert.equal(countChildren(tree, null), 3);
  assert.equal(countChildren(tree, 'a'), 2);
  assert.equal(countChildren(tree, 'a2'), 1);
});

test('countDescendants counts nested descendants', () => {
  const node = findNode(sampleTree(), 'a');
  assert.equal(countDescendants(node), 3);
  assert.equal(countDescendants({ id: 'x', children: [] }), 0);
  assert.equal(countDescendants(null), 0);
});

test('applyReorder moves a root node (immutable)', () => {
  const tree = sampleTree();
  const next = applyReorder(tree, null, 0, 1);
  assert.deepEqual(next.map((n) => n.id), ['b', 'a', 'c']);
  // input untouched
  assert.deepEqual(tree.map((n) => n.id), ['a', 'b', 'c']);
});

test('applyReorder moves a nested node (immutable)', () => {
  const tree = sampleTree();
  const next = applyReorder(tree, 'a', 0, 1);
  const a = findNode(next, 'a');
  assert.deepEqual(a.children.map((n) => n.id), ['a2', 'a1']);
  assert.deepEqual(findNode(tree, 'a').children.map((n) => n.id), ['a1', 'a2']);
});

test('applyReorder is a no-op on invalid indices', () => {
  const tree = sampleTree();
  assert.equal(applyReorder(tree, null, -1, 1), tree);
  assert.equal(applyReorder(tree, null, 0, 99), tree);
  assert.equal(applyReorder(tree, null, 1, 1), tree); // same reference — no actual reorder
});

test('reorderByIds reorders by explicit id order', () => {
  const tree = sampleTree();
  const next = reorderByIds(tree, 'a', ['a2', 'a1']);
  assert.deepEqual(findNode(next, 'a').children.map((n) => n.id), ['a2', 'a1']);
  // root level
  const root = reorderByIds(tree, null, ['c', 'b', 'a']);
  assert.deepEqual(root.map((n) => n.id), ['c', 'b', 'a']);
  // unknown ids are ignored
  const partial = reorderByIds(tree, null, ['zzz', 'b', 'a']);
  assert.deepEqual(partial.map((n) => n.id), ['b', 'a', 'c']);
});

test('addChildNode appends to a parent (immutable)', () => {
  const tree = sampleTree();
  const child = { id: 'a2b', label: 'A2b', children: [] };
  const next = addChildNode(tree, 'a2', child);
  assert.equal(findNode(next, 'a2').children.length, 2);
  assert.equal(findNode(next, 'a2').children[1].id, 'a2b');
  assert.equal(findNode(tree, 'a2').children.length, 1);
});

test('updateNode patches label/url/icon/expanded (immutable)', () => {
  const tree = sampleTree();
  const next = updateNode(tree, 'a2', { label: '  A2-new  ', url: '', icon: 'castle', expanded: false });
  const node = findNode(next, 'a2');
  assert.equal(node.label, 'A2-new');
  assert.equal(node.icon, 'castle');
  assert.equal(node.expanded, false);
  assert.equal(node.url, undefined);
  // untouched input
  assert.equal(findNode(tree, 'a2').label, 'A2');
});

test('updateNode leaves children untouched', () => {
  const tree = sampleTree();
  const next = updateNode(tree, 'a', { label: 'A-new', children: [] });
  assert.deepEqual(findNode(next, 'a').children.map((n) => n.id), ['a1', 'a2']);
});

test('removeNode removes a node and all descendants (immutable)', () => {
  const tree = sampleTree();
  const next = removeNode(tree, 'a2');
  assert.deepEqual(next.map((n) => n.id), ['a', 'b', 'c']);
  assert.deepEqual(findNode(next, 'a').children.map((n) => n.id), ['a1']);
  assert.equal(findNode(next, 'a2a'), null);
  // untouched input
  assert.deepEqual(findNode(tree, 'a').children.map((n) => n.id), ['a1', 'a2']);
});

test('cloneTree deep-copies the tree', () => {
  const tree = sampleTree();
  const copy = cloneTree(tree);
  assert.deepEqual(copy, tree);
  assert.notEqual(copy[0].children[0], tree[0].children[0]);
  assert.deepEqual(findNode(copy, 'a2a').label, 'A2a');
});
