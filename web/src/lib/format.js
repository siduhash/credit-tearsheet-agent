// Formatting helpers.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2025-02-12" -> "Feb 12, 2025"; anything else is returned as given. */
export function fmtDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : String(s || '');
}
export function ago(iso) {
  const t = Date.parse(iso);
  if (!t) return '';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return fmtDate(new Date(t).toISOString());
}
export const pct = (x, d = 0) => (x == null ? '–' : `${(x * 100).toFixed(d)}%`);
export const usd = (x, d = 2) => (x == null ? '–' : `$${Number(x).toFixed(d)}`);
export const secs = (ms) => (ms == null ? '–' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)} s`);
export const int = (n) => (n == null ? '–' : Number(n).toLocaleString('en-US'));
export const kchars = (n) => (n == null ? '–' : `${Math.round(n / 1000)}k`);
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const KEEP = new Set(['LLC', 'LP', 'LLP', 'L.P.', 'N.A.', 'USA', 'US', 'U.S.', 'II', 'III', 'IV', 'PLC', 'AG', 'SA', 'S.A.', 'NV', 'N.V.', 'BV', 'B.V.', 'SE', 'REIT', 'ETF', 'AB', 'ASA', 'KK', 'JPMORGAN']);
// Short words that are ordinary words in company names; other short words are usually acronyms (CBRE, IBM).
const WORDS = new Set('INC CO CORP LTD THE OF AND NEW ONE TWO BIG BANK LIFE HOME CARE FOOD BIO GOLD DATA OIL GAS CITY BAY SUN STAR BEST BUY WEST EAST NET WEB LAB LABS TECH FUND AIR SEA LAND ROCK PARK AUTO CASH CORE FIVE FOUR PLUS PRO TOP BLUE RED OPEN PURE TRUE EDGE MAX FIT RAIL SHIP CARS WAY PAY ART ARC ACE FOR GLOBAL HOLD'.split(' '));
/** EDGAR often stores names in capitals ("ARTIVION, INC."); show them in title case ("Artivion, Inc."), keeping acronyms. */
export function prettyName(name) {
  const s = String(name || '').trim();
  if (!s || s !== s.toUpperCase() || !/[A-Z]{3}/.test(s)) return s;
  return s.split(/(\s+|\/|-)/).map((w) => {
    const bare = w.replace(/[.,;]+$/, '');
    if (!/[A-Z]/.test(w) || KEEP.has(bare) || KEEP.has(w.replace(/[,;]$/, ''))) return bare === 'JPMORGAN' ? w.replace('JPMORGAN', 'JPMorgan') : w;
    if (w.includes('&') || (bare.length <= 4 && !WORDS.has(bare))) return w;
    return w.charAt(0) + w.slice(1).toLowerCase();
  }).join('');
}
