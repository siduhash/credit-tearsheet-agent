// Download the agreements listed in data/agreements.csv from SEC EDGAR into data/raw/.
// SEC's fair-access policy requires a User-Agent that names you and a contact email:
//   SEC_USER_AGENT="Your Name your.email@example.com" npm run fetch
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAgreements } from '../src/cli.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ua = process.env.SEC_USER_AGENT;
if (!ua || !/@/.test(ua)) {
  console.error('Set SEC_USER_AGENT to "Your Name your.email@example.com" (SEC requires a contact in the User-Agent).');
  process.exit(1);
}
const outDir = join(ROOT, 'data', 'raw');
mkdirSync(outDir, { recursive: true });
for (const a of loadAgreements()) {
  const out = join(outDir, `${a.slug}.htm`);
  if (existsSync(out)) { console.log(`${a.slug}: already downloaded`); continue; }
  const res = await fetch(a.edgar_url, { headers: { 'User-Agent': ua, 'Accept-Encoding': 'gzip, deflate' } });
  if (!res.ok) { console.error(`${a.slug}: HTTP ${res.status}`); continue; }
  writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  console.log(`${a.slug}: saved ${out}`);
  await new Promise((r) => setTimeout(r, 1000)); // stay far below SEC's 10 requests/second limit
}
