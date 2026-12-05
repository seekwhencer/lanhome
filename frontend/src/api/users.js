import { request } from './client.js';

export function getUsers() {
  return request('/api/users');
}

export function createUser({ name }) {
  return request('/api/users', { method: 'POST', body: { name } });
}

export function deleteUser(id) {
  return request(`/api/users/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function updateUser(id, patch) {
  return request(`/api/users/${encodeURIComponent(id)}`, { method: 'PUT', body: patch });
}
