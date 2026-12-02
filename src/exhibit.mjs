// Read an agreement's title page: is it a full credit agreement or an amendment, what is it called,
// when is it dated, who is the agent. Pure regex work, shared by the server (EDGAR search) and the
// browser (uploaded files).

export function headText(html) {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;|&#xa0;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&#8220;|&#8221;|&ldquo;|&rdquo;|&quot;/gi, '"')
    .replace(/&#8217;|&#8216;|&rsquo;|&lsquo;/gi, "'")
    .replace(/&#821[12];|&mdash;|&ndash;/gi, '-')
    .replace(/&#\d+;|&\w+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const ORD = 'FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH|THIRTEENTH|FOURTEENTH|FIFTEENTH';
const AGREEMENT_TITLE = new RegExp(
  String.raw`\b((?:(?:${ORD})\s+)?(?:AMENDED\s+AND\s+RESTATED\s+)?(?:(?:FIRST|SECOND)\s+LIEN\s+|SENIOR\s+SECURED\s+|SUPER\s*-?\s*PRIORITY\s+|SENIOR\s+|SECURED\s+|REVOLVING\s+|TERM\s+LOAN\s+|ABL\s+|ASSET[\s-]BASED\s+)*` +
  String.raw`(?:CREDIT\s+AND\s+GUARANT(?:Y|EE)|CREDIT|LOAN\s+AND\s+SECURITY|LOAN|FINANCING|TERM\s+LOAN|REVOLVING\s+CREDIT|RECEIVABLES\s+FINANCING)\s+AGREEMENT)\b`, 'i');
const AMENDMENT_TITLE = new RegExp(
  String.raw`\b(AMENDMENT\s+NO\.?\s*\d+|(?:${ORD})\s+(?:AMENDMENT|INCREMENTAL\s+(?:AMENDMENT|AGREEMENT|ASSUMPTION\s+AGREEMENT))|INCREMENTAL\s+(?:ASSUMPTION\s+|FACILITY\s+|JOINDER\s+|TERM\s+LOAN\s+)?(?:AGREEMENT|AMENDMENT)|(?:REFINANCING|EXTENSION|OMNIBUS|INCREMENTAL)\s+AMENDMENT|JOINDER\s+AGREEMENT|(?:LIMITED\s+)?WAIVER|CONSENT\s+AND\s+AMENDMENT|AMENDMENT\s+AGREEMENT|AMENDMENT)\b`, 'i');
const MONTH = '(?:January|February|March|April|May|June|July|August|September|October|November|December)';

/** Classify an exhibit from its first page: a full credit agreement, an amendment, or something else. */
export function describeExhibit(html) {
  const text = headText(html);
  const window = text.slice(0, 1400);
  const ag = AGREEMENT_TITLE.exec(window);
  const am = AMENDMENT_TITLE.exec(window);
  let kind = 'other';
  let title = '';
  let refersTo = '';
  if (ag && (!am || am.index > ag.index)) {
    kind = /RECEIVABLES/i.test(ag[1]) ? 'receivables' : 'agreement';
    title = ag[1];
  } else if (am && ag && ag.index - am.index < 200) {
    kind = 'amendment';
    refersTo = ag[1];
    title = `${am[1]} to ${ag[1]}`;
  } else if (am && /credit|loan/i.test(window.slice(am.index, am.index + 200))) {
    kind = 'amendment';
    title = window.slice(am.index, am.index + 90).replace(/\s+\S*$/, '');
  }
  title = title.replace(/\s+/g, ' ').trim();
  const titleCase = (s) => s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\bNo\b/g, 'No.').replace(/\.\./g, '.').replace(/\b(And|To|Of|The)\b/g, (w) => w.toLowerCase()).replace(/^./, (c) => c.toUpperCase());
  const dated = new RegExp(String.raw`dated\s+as\s+of\s+(${MONTH}\s+\d{1,2},\s+\d{4})`, 'i').exec(text.slice(0, 4000))?.[1]
    || new RegExp(String.raw`dated\s+(${MONTH}\s+\d{1,2},\s+\d{4})`, 'i').exec(text.slice(0, 4000))?.[1] || '';
  let agent = '';
  const am2 = /^(.{0,600}?),?\s+as\s+(?:the\s+)?(?:Administrative\s+Agent|Administrative\s+and\s+Collateral\s+Agent|Agent)\b/i.exec(text.slice(0, 6000));
  if (am2) {
    const pieces = am2[1].split(/,?\s+as\s+(?:the\s+)?[A-Za-z ,/]+?(?:,\s+|\s+and\s+)|;|\s+and\s+(?=[A-Z])/);
    agent = (pieces[pieces.length - 1] || '').replace(/^(?:and|AND)\s+/, '')
      .replace(/^(?:the\s+)?(?:several\s+)?(?:banks,?\s+financial\s+institutions\s+and\s+other\s+)?(?:financial\s+institutions|lenders?)\b.{0,60}?(?:hereto|agreement)\s*,?\s*/i, '')
      .replace(/[,\s]+$/, '').trim();
    if (agent.length > 90 || agent.length < 3) agent = '';
  }
  const datesMentioned = [...text.slice(0, 6000).matchAll(new RegExp(String.raw`${MONTH}\s+\d{1,2},\s+\d{4}`, 'gi'))].map((m) => m[0].replace(/\s+/g, ' '));
  return {
    kind,
    title: title ? titleCase(title) : '',
    refersTo: refersTo ? titleCase(refersTo) : '',
    datesMentioned: [...new Set(datesMentioned.map((d) => d.toLowerCase()))],
    dated,
    agent,
    conformedHint: /conformed copy|as amended (?:by|through)|reflecting (?:all )?amendments|attached hereto as (?:Annex|Exhibit) [A-Z0-9]+/i.test(text.slice(0, 8000)),
  };
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** "June 3, 2019" -> "2019-06-03" (or '' when it doesn't parse). */
export function isoDate(s) {
  const m = /^([A-Za-z]+)\s+(\d{1,2}),\s+(\d{4})$/.exec(String(s || '').trim());
  const mi = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
  return mi < 0 ? '' : `${m[3]}-${String(mi + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}
export const sameTitle = (a, b) => a.toLowerCase().replace(/^the\s+/, '').replace(/\s+/g, ' ') === b.toLowerCase().replace(/^the\s+/, '').replace(/\s+/g, ' ');

