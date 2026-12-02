#!/usr/bin/env node
// Local server for the web app: serves web/dist and runs the api/ functions the way Vercel does.
//   npm run build && node scripts/dev-server.mjs        (reads .env.local if present)
//   PORT=5180 OPENROUTER_API_KEY=... SEC_USER_AGENT="Your Name you@example.com" node scripts/dev-server.mjs
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(ROOT, 'web', 'dist');
const envFile = join(ROOT, '.env.local');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://local');
  if (url.pathname.startsWith('/api/')) {
    const name = url.pathname.slice(5).replace(/[^a-z-]/g, '');
    const file = join(ROOT, 'api', `${name}.js`);
    if (!existsSync(file)) { res.statusCode = 404; return res.end('{"error":"not_found"}'); }
    req.query = Object.fromEntries(url.searchParams);
    const mod = await import(pathToFileURL(file).href);
    return mod.default(req, res);
  }
  let path = normalize(join(DIST, decodeURIComponent(url.pathname)));
  if (!path.startsWith(DIST)) { res.statusCode = 403; return res.end(); }
  if (!existsSync(path) || statSync(path).isDirectory()) path = join(DIST, 'index.html'); // single-page app
  res.setHeader('Content-Type', TYPES[extname(path)] || 'application/octet-stream');
  res.end(readFileSync(path));
});
const port = Number(process.env.PORT || 5180);
server.listen(port, () => console.log(`Tearsheet Agent on http://localhost:${port}`));
