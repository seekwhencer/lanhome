import { request } from './client.js';

export function getMe(userId) {
  return request('/api/me', { userId });
}

export function updateMe(payload, userId) {
  return request('/api/me', { method: 'PUT', body: payload, userId });
}
