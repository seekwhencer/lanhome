export class ApiError extends Error {
  constructor(message, { status = 0, code = 'unknown', details = undefined } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getUserId() {
  try {
    const raw = localStorage.getItem('lanhome.user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return typeof parsed?.id === 'string' ? parsed.id : null;
  } catch {
    return null;
  }
}

async function parseError(res) {
  let body = null;
  try {
    body = await res.json();
  } catch {
    // non-JSON error body
  }
  const message = body?.error || `Request failed (${res.status})`;
  return new ApiError(message, {
    status: res.status,
    code: body?.code || 'http_error',
    details: body?.details,
  });
}

export async function request(path, { method = 'GET', body, userId, headers = {} } = {}) {
  const uid = userId ?? getUserId();
  const res = await fetch(path, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(uid ? { 'X-User-Id': uid } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  if (!res.ok) throw await parseError(res);
  try {
    return await res.json();
  } catch {
    return null;
  }
}
