// SEC EDGAR access for the agent: company search, finding a company's latest credit agreement, and
// fetching the document. Every request carries the SEC_USER_AGENT contact string and stays well under
// SEC's fair-access limit of 10 requests per second.
import { env } from './config.mjs';
import { HttpError } from './http.mjs';
import { describeExhibit, isoDate, sameTitle } from '../src/exhibit.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let nextSlot = 0;
async function throttle(gapMs = 150) {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + gapMs;
  if (at > now) await sleep(at - now);
}

function userAgent() {
  const ua = env.secUserAgent();
  if (!ua) throw new HttpError(503, 'not_configured', 'SEC access is not configured on this server (set SEC_USER_AGENT).');
  return ua;
}

/** Decode HTML bytes using the declared charset, falling back to Windows-1252 (common in older EDGAR files). */
export function decodeHtml(bytes, contentType = '') {
  const declared = /charset=([\w-]+)/i.exec(contentType)?.[1]
    || /<meta[^>]+charset=["']?([\w-]+)/i.exec(new TextDecoder('latin1').decode(bytes.subarray(0, 4096)))?.[1];
  const label = (declared || '').toLowerCase();
  if (label && label !== 'utf-8' && label !== 'utf8') {
    try { return new TextDecoder(label === 'iso-8859-1' || label === 'us-ascii' ? 'windows-1252' : label).decode(bytes); } catch { /* fall through */ }
  }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

/** GET from SEC. With maxBytes, stop reading once that much has arrived (enough to read a title page). */
async function secGet(url, { maxBytes = 15_000_000, json = false, timeoutMs = 25000 } = {}) {
  await throttle();
  let res;
  try {
    res = await fetch(url, { headers: { 'User-Agent': userAgent(), Accept: json ? 'application/json' : '*/*' }, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new HttpError(504, 'sec_unreachable', `SEC EDGAR did not respond (${e.name === 'TimeoutError' ? 'timed out' : e.message}).`);
  }
  if (res.status === 429 || res.status === 403) throw new HttpError(503, 'sec_busy', 'SEC EDGAR is limiting requests right now. Try again in a minute.');
  if (res.status === 404) throw new HttpError(404, 'not_found', 'That document is not on SEC EDGAR.');
  if (!res.ok) throw new HttpError(502, 'sec_error', `SEC EDGAR answered ${res.status}.`);
  const reader = res.body.getReader();
  const chunks = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    n += value.length;
    if (n >= maxBytes) { reader.cancel().catch(() => {}); break; }
  }
  const bytes = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) { bytes.set(c, o); o += c.length; }
  if (json) return JSON.parse(new TextDecoder('utf-8').decode(bytes));
  return { bytes, contentType: res.headers.get('content-type') || '', complete: n < maxBytes };
}

export const normalizeCik = (cik) => {
  const d = String(cik || '').replace(/\D/g, '');
  if (!d || d.length > 10) throw new HttpError(400, 'bad_cik', 'A company identifier (CIK) is required.');
  return d.padStart(10, '0');
};

/** Company autocomplete, from EDGAR full-text search's entity index. */
export async function searchEntities(q) {
  const text = String(q || '').trim().slice(0, 80);
  if (text.length < 2) return [];
  const j = await secGet(`https://efts.sec.gov/LATEST/search-index?keysTyped=${encodeURIComponent(text)}`, { json: true });
  return (j.hits?.hits || []).slice(0, 10).map((h) => {
    const entity = String(h._source?.entity || '');
    const tickers = String(h._source?.tickers || '').split(/[\s,]+/).filter(Boolean);
    return { cik: normalizeCik(h._id), name: entity.replace(/\s*\([A-Z0-9.,\- ]+\)\s*$/, '').trim() || entity, tickers };
  });
}

const QUERY = '"credit agreement" OR "credit and guaranty agreement" OR "loan agreement" OR "financing agreement" OR "loan and security agreement"';

/**
 * Find a company's latest credit agreement on EDGAR.
 * 1. Full-text search the company's filings from the last `years` for credit-agreement language.
 * 2. Keep material-contract exhibits (EX-10.x), newest first.
 * 3. Read the title page of the newest few and classify each as a full agreement or an amendment.
 * 4. Pick the newest full agreement; list amendments filed after it, which change its terms.
 */
export async function findAgreements(cikRaw, { years = 8, maxRead = 12 } = {}) {
  const cik = normalizeCik(cikRaw);
  const t0 = Date.now();
  const enddt = new Date().toISOString().slice(0, 10);
  const startdt = new Date(Date.now() - years * 365.25 * 864e5).toISOString().slice(0, 10);
  const hits = [];
  let total = 0;
  for (let from = 0; from < 300; from += 100) {
    const url = `https://efts.sec.gov/LATEST/search-index?q=${encodeURIComponent(QUERY)}&ciks=${cik}&dateRange=custom&startdt=${startdt}&enddt=${enddt}${from ? `&from=${from}` : ''}`;
    const j = await secGet(url, { json: true });
    total = j.hits?.total?.value ?? 0;
    const page = j.hits?.hits ?? [];
    hits.push(...page);
    if (page.length < 100 || hits.length >= total) break;
  }
  const recent = [...hits].sort((a, b) => String(b._source?.file_date).localeCompare(String(a._source?.file_date)));
  const own = recent.flatMap((h) => h._source?.display_names || []).find((n) => n.includes(`CIK ${cik}`)) || '';
  const entity = { cik, name: own.replace(/\s*\(CIK \d+\)\s*$/, '').replace(/\s*\([A-Z0-9., -]+\)\s*$/, '').replace(/\s+/g, ' ').trim() };
  const seen = new Set();
  const exhibits = hits
    .filter((h) => /^EX-10/i.test(h._source?.file_type || '') && !seen.has(h._id) && seen.add(h._id))
    .map((h) => {
      const [adsh, file] = h._id.split(':');
      return { id: h._id, filed: h._source.file_date, form: h._source.form, exhibit: h._source.file_type, url: `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${adsh.replace(/-/g, '')}/${file}` };
    })
    .sort((a, b) => b.filed.localeCompare(a.filed) || a.exhibit.localeCompare(b.exhibit));
  const read = exhibits.slice(0, maxRead);
  // Title pages are read in parallel; throttle() still spaces the requests out for SEC.
  await Promise.all(read.map(async (ex) => {
    try {
      const { bytes, contentType } = await secGet(ex.url, { maxBytes: 24_000, timeoutMs: 10000 });
      Object.assign(ex, describeExhibit(decodeHtml(bytes, contentType)));
    } catch (e) {
      Object.assign(ex, { kind: 'unreadable', title: '', refersTo: '', datesMentioned: [], dated: '', agent: '', conformedHint: false, error: e.message });
    }
    ex.datedIso = isoDate(ex.dated);
  }));
  // The latest agreement is the one with the latest date of its own (an old agreement is often re-filed
  // with a later report), then the latest filing.
  const agreements = read.filter((x) => x.kind === 'agreement')
    .sort((a, b) => (b.datedIso || b.filed).localeCompare(a.datedIso || a.filed) || b.filed.localeCompare(a.filed));
  const pick = agreements[0] || null;
  // Amendments filed since that agreement and aimed at it: same agreement title, or they cite its date.
  const amends = (x) => pick && x.kind === 'amendment' && x.filed >= pick.filed &&
    (x.refersTo ? sameTitle(x.refersTo, pick.title) : Boolean(pick.dated) && x.datesMentioned.includes(pick.dated.toLowerCase().replace(/\s+/g, ' ')));
  const later = read.filter(amends).sort((a, b) => a.filed.localeCompare(b.filed));
  for (const x of read) delete x.datesMentioned;
  return {
    entity,
    search: { query: QUERY, from: startdt, to: enddt, filingsMatched: total, exhibits: exhibits.length, read: read.length },
    candidates: read,
    pickId: pick?.id || null,
    laterAmendmentIds: later.map((x) => x.id),
    ms: Date.now() - t0,
  };
}

/** Fetch an EDGAR document (only www.sec.gov/Archives) and return its text, decoded. */
export async function fetchDocument(rawUrl) {
  let u;
  try { u = new URL(String(rawUrl)); } catch { throw new HttpError(400, 'bad_url', 'Not a valid URL.'); }
  if (u.protocol !== 'https:' || u.hostname !== 'www.sec.gov' || !u.pathname.startsWith('/Archives/edgar/data/') || u.search || u.hash) {
    throw new HttpError(400, 'bad_url', 'Only documents on www.sec.gov/Archives/edgar/data can be fetched.');
  }
  if (!/\.(htm|html|txt)$/i.test(u.pathname)) throw new HttpError(415, 'unsupported', 'Only HTML or text exhibits can be read from EDGAR. Download a PDF and upload it instead.');
  const { bytes, contentType, complete } = await secGet(u.href, { maxBytes: 12_000_000, timeoutMs: 40000 });
  if (!complete) throw new HttpError(413, 'too_large', 'This document is larger than 12 MB. Upload it as a file instead.');
  return decodeHtml(bytes, contentType);
}
