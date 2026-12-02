// Small helpers shared by the API functions in api/ (Vercel Node functions, also run by scripts/dev-server.mjs).

export class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function sendJson(res, status, body, cache) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cache || 'no-store');
  res.end(JSON.stringify(body));
}

/** Wrap a handler so thrown HttpErrors become JSON answers and anything else a generic 500. */
export function handler(fn, { methods = ['GET'] } = {}) {
  return async (req, res) => {
    try {
      if (!methods.includes(req.method)) throw new HttpError(405, 'method_not_allowed', `Use ${methods.join(' or ')}.`);
      await fn(req, res);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status >= 500) console.error(e);
      sendJson(res, status, {
        error: e instanceof HttpError ? e.code : 'server_error',
        message: e instanceof HttpError ? e.message : 'Something went wrong on the server. Try again.',
      });
    }
  };
}

export function query(req) {
  if (req.query) return req.query;
  return Object.fromEntries(new URL(req.url, 'http://local').searchParams);
}

export async function jsonBody(req, maxBytes = 400_000) {
  if (req.body && typeof req.body === 'object') return req.body; // Vercel parses JSON bodies
  const chunks = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > maxBytes) throw new HttpError(413, 'too_large', 'Request body is too large.');
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw new HttpError(400, 'bad_json', 'Body must be JSON.'); }
}

export function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || 'unknown';
}

// Best-effort, per-instance sliding-window limits. The hard ceiling on spend is the API key's own limit.
const buckets = new Map();
export function rateLimit(key, limit, windowMs) {
  const now = Date.now();
  const hits = (buckets.get(key) || []).filter((t) => now - t < windowMs);
  if (hits.length >= limit) {
    const wait = Math.ceil((windowMs - (now - hits[0])) / 60000);
    throw new HttpError(429, 'rate_limited', `This demo allows ${limit} requests per ${Math.round(windowMs / 60000)} minutes. Try again in about ${wait} min.`);
  }
  hits.push(now);
  buckets.set(key, hits);
}
