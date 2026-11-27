#!/usr/bin/env node
// Usage:
//   node src/cli.mjs parse   -> data/parsed/<slug>.json  (sections + definitions)
//   node src/cli.mjs packs   -> data/packs/<slug>/<group>.md + manifest.json (what each model call sees)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseAgreement } from './agreement.mjs';
import { buildPacks, renderPack } from './packs.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export function readCsv(path) {
  const rows = [];
  const text = readFileSync(path, 'utf8').trim();
  for (const line of text.split(/\r?\n/)) {
    const cells = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
      else if (ch === ',' && !q) { cells.push(cur); cur = ''; }
      else cur += ch;
    }
    cells.push(cur);
    rows.push(cells);
  }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

export function loadAgreements() {
  return readCsv(join(ROOT, 'data', 'agreements.csv'));
}

export function loadParsed(slug) {
  const p = join(ROOT, 'data', 'parsed', `${slug}.json`);
  if (existsSync(p)) return JSON.parse(readFileSync(p, 'utf8'));
  const doc = parseAgreement(readFileSync(join(ROOT, 'data', 'raw', `${slug}.htm`), 'utf8'));
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(doc));
  return doc;
}

function cmdParse() {
  for (const a of loadAgreements()) {
    const raw = join(ROOT, 'data', 'raw', `${a.slug}.htm`);
    if (!existsSync(raw)) { console.log(`${a.slug}: missing ${raw} (run npm run fetch)`); continue; }
    const doc = parseAgreement(readFileSync(raw, 'utf8'));
    const out = join(ROOT, 'data', 'parsed', `${a.slug}.json`);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify(doc));
    console.log(`${a.slug}: ${doc.sections.length} sections, ${doc.definitions.length} definitions, ${doc.text.length.toLocaleString()} chars`);
  }
}

function cmdPacks() {
  const schema = JSON.parse(readFileSync(join(ROOT, 'schema', 'fields.json'), 'utf8'));
  for (const a of loadAgreements()) {
    const doc = loadParsed(a.slug);
    const packs = buildPacks(doc, schema);
    const dir = join(ROOT, 'data', 'packs', a.slug);
    mkdirSync(dir, { recursive: true });
    const manifest = [];
    for (const p of packs) {
      writeFileSync(join(dir, `${p.group}.md`), renderPack(p, a));
      manifest.push({
        group: p.group,
        name: p.groupName,
        fields: p.fields.map((f) => f.id),
        chars: p.chars,
        est_tokens: Math.round(p.chars / 4),
        excerpts: p.excerpts.map((e) => ({ ref: e.ref, chars: e.text.length, truncated: e.truncated })),
        omitted: p.omitted,
      });
    }
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
    const total = manifest.reduce((s, m) => s + m.chars, 0);
    console.log(`${a.slug}: ${packs.length} packs, ${total.toLocaleString()} chars (~${Math.round(total / 4).toLocaleString()} tokens) vs ${doc.text.length.toLocaleString()} chars in the full agreement`);
    for (const m of manifest) {
      const trunc = m.excerpts.filter((e) => e.truncated).length;
      console.log(`   ${m.group} ${m.name}: ${m.excerpts.length} excerpts, ${m.chars.toLocaleString()} chars${trunc ? `, ${trunc} truncated` : ''}${m.omitted.length ? `, ${m.omitted.length} omitted` : ''}`);
    }
  }
}

// Only dispatch when run directly (other scripts import the helpers above).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cmd = process.argv[2];
  if (cmd === 'parse') cmdParse();
  else if (cmd === 'packs') cmdPacks();
  else { console.error('usage: node src/cli.mjs parse|packs'); process.exit(1); }
}
