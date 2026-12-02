// Calls to the app's own API (api/*.js). Errors carry the server's code and plain-language message.

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request(path, opts = {}) {
  let res;
  try {
    res = await fetch(path, opts);
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new ApiError(0, 'offline', 'Could not reach the server. Check your connection and try again.');
  }
  if (opts.raw && res.ok) return res.text();
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, body.error || 'error', body.message || `The server answered ${res.status}.`);
  return body;
}

export const api = {
  status: () => request('/api/status'),
  companies: (q, signal) => request(`/api/companies?q=${encodeURIComponent(q)}`, { signal }),
  agreements: (cik) => request(`/api/agreements?cik=${encodeURIComponent(cik)}`),
  document: (url) => request(`/api/document?url=${encodeURIComponent(url)}`, { raw: true }),
  extract: (body, signal) => request('/api/extract', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  }),
};
