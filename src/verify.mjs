// Check each model answer against the source text and decide whether it can skip human review.

/** Normalize text so a faithful quote matches despite curly quotes, dashes and spacing. */
export function normalizeForMatch(s) {
  return (s || '')
    .toLowerCase()
    .replace(/[“”„"]/g, '"')
    .replace(/[‘’‚']/g, "'")
    .replace(/[‐‑‒–—―]/g, '-')
    .replace(/­/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:)\]])/g, '$1')
    .replace(/([(\[])\s+/g, '$1')
    .trim();
}

/** "Section 6.10(a)(ii)" -> "6.10"; "1.01 \"Consolidated EBITDA\"" -> "1.1" (labels drop leading zeros). */
export function citedSectionLabel(cited) {
  const m = /(\d{1,2})\.(\d{1,3})/.exec(cited || '');
  return m ? `${Number(m[1])}.${Number(m[2])}` : null;
}

/**
 * @returns { status: 'verified' | 'verified_other_section' | 'not_found' | 'too_short' | 'no_answer', where? }
 */
export function verifyQuote(doc, answer) {
  if (!answer.found) return { status: 'no_answer' };
  const q = normalizeForMatch(answer.quote);
  if (q.length < 15) return { status: 'too_short' };
  const label = citedSectionLabel(answer.section);
  const sec = label ? doc.sections.find((s) => s.label === label) : null;
  if (sec && normalizeForMatch(sec.text).includes(q)) return { status: 'verified', where: sec.label };
  const full = normalizeForMatch(doc.text);
  const at = full.indexOf(q);
  if (at >= 0) {
    const raw = doc.sections.find((s) => normalizeForMatch(s.text).includes(q));
    return { status: 'verified_other_section', where: raw ? raw.label : null };
  }
  return { status: 'not_found' };
}

/**
 * Routing rule: only a found answer, with a verbatim quote in the cited section and high confidence,
 * goes straight to the tear sheet. "Not in agreement" answers always get a human check, because
 * absence can't be proven with a quote.
 */
export function route(answer, check) {
  if (answer.found && check.status === 'verified' && answer.confidence === 'high') return 'auto';
  return 'review';
}
