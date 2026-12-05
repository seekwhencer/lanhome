import { request } from './client.js';

export function getLinks(userId) {
  return request('/api/links', { userId });
}

export function createLink(userId, { label, url, icon, expanded, children } = {}) {
  const body = { label };
  if (url !== undefined && url !== '') body.url = url;
  if (icon !== undefined && icon !== '') body.icon = icon;
  if (expanded !== undefined) body.expanded = expanded;
  if (children !== undefined) body.children = children;
  return request('/api/links', { method: 'POST', body, userId });
}

export function createChild(userId, parentId, { label, url, icon, expanded } = {}) {
  const body = { label };
  if (url !== undefined && url !== '') body.url = url;
  if (icon !== undefined && icon !== '') body.icon = icon;
  if (expanded !== undefined) body.expanded = expanded;
  return request(`/api/links/${encodeURIComponent(parentId)}/children`, { method: 'POST', body, userId });
}

export function updateLink(userId, id, patch) {
  const body = {};
  if (patch.label !== undefined) body.label = patch.label;
  if (patch.url !== undefined) body.url = patch.url;
  if (patch.icon !== undefined) body.icon = patch.icon;
  if (patch.expanded !== undefined) body.expanded = patch.expanded;
  return request(`/api/links/${encodeURIComponent(id)}`, { method: 'PUT', body, userId });
}

export function deleteLink(userId, id) {
  return request(`/api/links/${encodeURIComponent(id)}`, { method: 'DELETE', userId });
}

export function reorderLinks(userId, items) {
  return request('/api/links/reorder', { method: 'POST', body: { items }, userId });
}
