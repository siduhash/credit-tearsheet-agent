// Run with: npm test   (needs the agreements in data/raw; run `npm run fetch` first)
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { flatten, parseAgreement, parseToc } from '../src/agreement.mjs';
import { citedSectionLabel, normalizeForMatch, route, verifyQuote } from '../src/verify.mjs';

const raw = (slug) => `data/raw/${slug}.htm`;
const have = ['sinclair_2025', 'ranpak_2024', 'artivion_2024'].every((s) => existsSync(raw(s)));

test('section labels normalize the way citations are written', () => {
  assert.equal(citedSectionLabel('Section 6.10(a)(ii)'), '6.10');
  assert.equal(citedSectionLabel('1.01 "Consolidated EBITDA"'), '1.1');
  assert.equal(citedSectionLabel('none'), null);
});

test('quote matching ignores curly quotes, dashes and spacing', () => {
  assert.equal(normalizeForMatch('the “Floor”  —  0.00%'), normalizeForMatch('the "Floor" - 0.00%'));
});

test('table of contents entries are read with their titles', () => {
  const toc = parseToc('SECTION 6.12 Covenant Suspension SECTION 6.13 Priming Financing/Liability Management Transactions ARTICLE VII');
  assert.equal(toc.get('6.13').title, 'Priming Financing/Liability Management Transactions');
});

test('flatten keeps line starts aligned with the joined text', () => {
  const f = flatten(['SECTION 1.01 Defined Terms.', 'Body']);
  assert.equal(f.text.slice(f.lineStarts[1]), 'Body');
});

test('routing sends only verified, high-confidence answers straight through', () => {
  assert.equal(route({ found: true, confidence: 'high' }, { status: 'verified' }), 'auto');
  assert.equal(route({ found: true, confidence: 'medium' }, { status: 'verified' }), 'review');
  assert.equal(route({ found: false, confidence: 'high' }, { status: 'no_answer' }), 'review');
});

test('parses all three agreements into numbered sections and definitions', { skip: !have }, () => {
  const expect = {
    sinclair_2025: { minSections: 110, minDefs: 450, mustHave: ['6.10', '6.13', '2.20', '9.2'] },
    ranpak_2024: { minSections: 110, minDefs: 450, mustHave: ['6.15', '2.22', '6.4', '9.2'] },
    artivion_2024: { minSections: 140, minDefs: 300, mustHave: ['6.7', '2.24', '2.14', '10.5'] },
  };
  for (const [slug, e] of Object.entries(expect)) {
    const doc = parseAgreement(readFileSync(raw(slug), 'utf8'));
    assert.ok(doc.sections.length >= e.minSections, `${slug}: ${doc.sections.length} sections`);
    assert.ok(doc.definitions.length >= e.minDefs, `${slug}: ${doc.definitions.length} definitions`);
    const labels = new Set(doc.sections.map((s) => s.label));
    for (const l of e.mustHave) assert.ok(labels.has(l), `${slug}: missing section ${l}`);
    // Every quote taken from a section verifies against that section.
    const s = doc.sections.find((x) => x.label === e.mustHave[0]);
    const quote = s.text.slice(40, 160);
    assert.equal(verifyQuote(doc, { found: true, section: s.label, quote }).status, 'verified');
  }
});

test('a document with no numbered sections parses without error', async () => {
  const { parseLines, textToLines } = await import('../src/parse.mjs');
  const d = parseLines(textToLines('MEMORANDUM\n\nA short note about lunch. Two turkey sandwiches.\n'));
  assert.equal(d.sections.length, 0);
  assert.equal(d.definitions.length, 0);
});

test('the browser HTML reader matches the Node reader', async () => {
  const { DOMParser } = await import('linkedom');
  const { htmlToLinesDom } = await import('../src/html-dom.mjs');
  const { htmlToLines } = await import('../src/html-node.mjs');
  const html = '<html><body><p>SECTION 1.01 Defined Terms. As used herein:</p><table><tr><td>Category 1</td><td>4.50%</td></tr></table><p>Page 2</p><p>“Borrower” means Acme Corp.</p></body></html>';
  assert.deepEqual(htmlToLinesDom(html, DOMParser), htmlToLines(html));
});

test('PDF rows rebuild into paragraphs, without page numbers or running headers', async () => {
  const { pagesToLines } = await import('../src/pdf-lines.mjs');
  const page = (n, rows) => ({ width: 612, height: 792, items: [
    { str: 'Execution Version', x: 250, y: 760, w: 90, h: 9 },
    ...rows.map(([str, y, x = 72]) => ({ str, x, y, w: str.length * 5.5, h: 11 })),
    { str: String(n), x: 300, y: 40, w: 8, h: 10 },
  ] });
  const pages = [1, 2, 3, 4].map((n) => page(n, [
    [`Section ${n}.01 Priming Financing/Liability Management`, 700],
    ['Transactions. The Borrower shall not', 686],
    ['permit any such transaction.', 672],
  ]));
  const { lines, linePages } = pagesToLines(pages);
  assert.equal(lines.length, 4);
  assert.equal(lines[0], 'Section 1.01 Priming Financing/Liability Management Transactions. The Borrower shall not permit any such transaction.');
  assert.deepEqual(linePages, [1, 2, 3, 4]);
});
