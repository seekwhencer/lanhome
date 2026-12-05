function asArray(value) {
  return Array.isArray(value) ? value : [];
}

/**
 * Pure tree helpers for the links tree.
 * All functions are immutable: the input tree is never mutated, a new tree is returned.
 * A node looks like { id, label, url?, icon?, expanded?, children?: [...] }.
 * The root list is a plain array of nodes (parentId = null for root items).
 */

export function findNode(tree, id) {
  for (const node of asArray(tree)) {
    if (node?.id === id) return node;
    const found = findNode(asArray(node?.children), id);
    if (found) return found;
  }
  return null;
}

/**
 * Returns { parentId, index, parentNode } of the node with the given id, or null.
 * For a root node parentId is null and parentNode is null; for a nested node
 * parentId is the parent's id and parentNode is the parent node object.
 */
export function findParent(tree, id) {
  return findParentIn(asArray(tree), id, null, null);
}

function findParentIn(nodes, id, parentId, parentNode) {
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    if (node?.id === id) return { parentId, index: i, parentNode };
    const childFind = findParentIn(asArray(node?.children), id, node?.id ?? null, node ?? null);
    if (childFind) return childFind;
  }
  return null;
}

/** Flatten the tree into a list of { node, parentId, depth, index }. */
export function flattenTree(tree) {
  const out = [];
  const walk = (nodes, parentId, depth) => {
    nodes.forEach((node, index) => {
      out.push({ node, parentId, depth, index });
      if (Array.isArray(node?.children)) walk(node.children, node.id, depth + 1);
    });
  };
  walk(asArray(tree), null, 0);
  return out;
}

/** 0-based depth of a node; null if not found. Root nodes are depth 0. */
export function getDepth(tree, id) {
  const entry = flattenTree(tree).find((e) => e.node?.id === id);
  return entry ? entry.depth : null;
}

/** Deepest level in the tree (0 = root-only, empty tree = -1). */
export function getMaxDepth(tree) {
  const entries = flattenTree(tree);
  if (entries.length === 0) return -1;
  return entries.reduce((max, e) => Math.max(max, e.depth), 0);
}

/** Number of nodes directly below the given node (children + all descendants). */
export function countDescendants(node) {
  if (!node || !Array.isArray(node.children)) return 0;
  let count = 0;
  const walk = (children) => {
    for (const child of children) {
      count += 1;
      if (Array.isArray(child?.children)) walk(child.children);
    }
  };
  walk(node.children);
  return count;
}

/** Total number of nodes (all levels). */
export function countNodes(tree) {
  return asArray(tree).reduce((sum, node) => sum + 1 + countDescendants(node), 0);
}

/** Number of direct children of the given parentId (root list length for null). */
export function countChildren(tree, parentId) {
  if (parentId === null || parentId === undefined) return asArray(tree).length;
  const parent = findNode(tree, parentId);
  return parent && Array.isArray(parent.children) ? parent.children.length : 0;
}

/** Append a child (immutable). Returns new tree. */
export function addChildNode(tree, parentId, child) {
  if (parentId === null || parentId === undefined) {
    return [...asArray(tree), child];
  }
  return asArray(tree).map((node) => {
    if (node?.id === parentId) {
      return { ...node, children: [...asArray(node.children), child] };
    }
    if (Array.isArray(node?.children)) {
      return { ...node, children: addChildNode(node.children, parentId, child) };
    }
    return node;
  });
}

/** Merge a partial patch into a node (immutable). Children are never touched. */
export function updateNode(tree, id, patch) {
  return asArray(tree).map((node) => {
    if (node?.id === id) {
      const next = { ...node };
      for (const [key, value] of Object.entries(patch ?? {})) {
        if (key === 'children' || value === undefined) continue;
        if (key === 'url' || key === 'icon' || key === 'label') {
          const trimmed = typeof value === 'string' ? value.trim() : value;
          if (trimmed === '') delete next[key];
          else next[key] = trimmed;
        } else if (key === 'expanded') {
          next.expanded = Boolean(value);
        } else {
          next[key] = value;
        }
      }
      return next;
    }
    if (Array.isArray(node?.children)) {
      return { ...node, children: updateNode(node.children, id, patch) };
    }
    return node;
  });
}

/** Remove a node (with all descendants) from the tree. Returns new tree. */
export function removeNode(tree, id) {
  return asArray(tree)
    .filter((node) => node?.id !== id)
    .map((node) => (
      Array.isArray(node?.children) ? { ...node, children: removeNode(node.children, id) } : node
    ));
}

/**
 * Reorder the list of nodes with the given parentId (root list when parentId is null)
 * from fromIndex to toIndex (0-based). Returns a new tree.
 */
export function applyReorder(tree, parentId, fromIndex, toIndex) {
  if (parentId === null || parentId === undefined) {
    return reorderList(asArray(tree), fromIndex, toIndex);
  }
  return asArray(tree).map((node) => {
    if (node?.id === parentId) {
      return { ...node, children: reorderList(asArray(node.children), fromIndex, toIndex) };
    }
    if (Array.isArray(node?.children)) {
      return { ...node, children: applyReorder(node.children, parentId, fromIndex, toIndex) };
    }
    return node;
  });
}

/**
 * Reorder the list of nodes with the given parentId to match orderedIds.
 * Unknown ids and duplicated ids are ignored; unlisted nodes keep appending in place.
 */
export function reorderByIds(tree, parentId, orderedIds) {
  if (!Array.isArray(orderedIds)) return tree;
  if (parentId === null || parentId === undefined) {
    return reorderListToIds(asArray(tree), orderedIds);
  }
  return asArray(tree).map((node) => {
    if (node?.id === parentId) {
      return { ...node, children: reorderListToIds(asArray(node.children), orderedIds) };
    }
    if (Array.isArray(node?.children)) {
      return { ...node, children: reorderByIds(node.children, parentId, orderedIds) };
    }
    return node;
  });
}

function reorderList(nodes, fromIndex, toIndex) {
  if (fromIndex === toIndex) return nodes;
  const list = [...nodes];
  if (fromIndex < 0 || fromIndex >= list.length || toIndex < 0 || toIndex >= list.length) return nodes;
  const [item] = list.splice(fromIndex, 1);
  list.splice(toIndex, 0, item);
  return list;
}

function reorderListToIds(nodes, orderedIds) {
  const byId = new Map(nodes.map((node) => [node?.id, node]));
  const out = [];
  const seen = new Set();
  for (const id of orderedIds) {
    const node = byId.get(id);
    if (node && !seen.has(node.id)) {
      out.push(node);
      seen.add(node.id);
    }
  }
  for (const node of nodes) {
    if (node && !seen.has(node.id)) {
      out.push(node);
      seen.add(node.id);
    }
  }
  return out;
}

/** Deep clone of a tree (children always present as arrays). */
export function cloneTree(tree) {
  return asArray(tree).map((node) => ({
    ...node,
    children: Array.isArray(node?.children) ? cloneTree(node.children) : [],
  }));
}
