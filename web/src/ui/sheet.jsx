// The tear sheet (fields grouped as an analyst reads them) and the field inspector (value, review actions,
// and the clause behind it). Used for live analyses and for the graded evaluation runs.
import { useEffect, useMemo, useRef, useState } from 'react';
import { citedSectionLabels } from '../../../src/verify.mjs';
import { FIELD, GROUPS } from '../lib/schema.js';
import { Icon } from './icons.jsx';
import { Badge, Button, STATUS } from './kit.jsx';

export function shortCite(s) {
  const parts = String(s || '').split(/;\s*/).filter(Boolean);
  if (!parts.length) return '';
  let first = parts[0].replace(/^Sections?\s+/i, '').trim();
  if (first.length > 34) first = `${first.slice(0, 32).replace(/\s+\S*$/, '')}…`;
  return parts.length > 1 ? `${first} +${parts.length - 1} more` : first;
}

/** Field values: plain text, or a small table when the value is one row per line with " | " between cells (A5). */
export function ValueView({ fid, text, empty = 'Not in this agreement', compact = false }) {
  if (!text) return <span className="na">{empty}</span>;
  const lines = String(text).split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const cells = lines.map((l) => l.split(/\s*\|\s*/));
  const wordy = cells.some((r) => r.slice(1).some((c) => c.length > 26));
  if (lines.length && lines.every((l) => l.includes(' | ')) && (compact || wordy)) {
    const head = compact ? [] : (FIELD[fid]?.format || '').replace(/^[^:]*:\s*/, '').replace(/\.$/, '').split(/\s*\|\s*/).map((h) => h.replace(/\s*\(.*$/, '').replace(/^./, (c) => c.toUpperCase()));
    return (
      <div className="vlist">
        {cells.map(([name, ...rest], i) => (
          <div key={i}><b>{name}</b>
            {head.length === rest.length + 1 ? <span>{rest.map((c, j) => <span key={j} className="kv"><i>{head[j + 1]}</i> {c}</span>)}</span> : <span>{rest.filter(Boolean).join(' · ')}</span>}
          </div>
        ))}
      </div>
    );
  }
  if (false) {
    return (
      <div className="vlist">
        {lines.map((l, i) => { const [name, ...rest] = l.split(/\s*\|\s*/); return <div key={i}><b>{name}</b><span>{rest.filter(Boolean).join(' · ')}</span></div>; })}
      </div>
    );
  }
  if (lines.length && lines.every((l) => l.includes(' | '))) {
    const head = (FIELD[fid]?.format || '').replace(/^[^:]*:\s*/, '').replace(/\.$/, '').split(/\s*\|\s*/).map((h) => h.replace(/\s*\(.*$/, '').replace(/^./, (c) => c.toUpperCase()));
    const rows = lines.map((l) => l.split(/\s*\|\s*/));
    const n = Math.max(...rows.map((r) => r.length));
    return (
      <table className="vtable">
        {head.length === n ? <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead> : null}
        <tbody>{rows.map((r, i) => <tr key={i}>{Array.from({ length: n }, (_, j) => <td key={j}>{r[j] || ''}</td>)}</tr>)}</tbody>
      </table>
    );
  }
  return <span className="text">{text}</span>;
}

const OPEN = new Set(['review', 'absent', 'failed']);
const ACCEPTED = new Set(['auto', 'approved', 'edited']);
export const isOpen = (s) => OPEN.has(s);

export function TearSheet({ answers, statusOf, valueOf, selected, onSelect, filter = 'all', groupState = {}, verdictOf, keyOf, scrollKey }) {
  const rowRefs = useRef({});
  useEffect(() => { if (scrollKey) rowRefs.current[selected]?.scrollIntoView({ block: 'nearest' }); }, [scrollKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const show = (fid) => filter === 'all' || (filter === 'open' && OPEN.has(statusOf(fid))) || (filter === 'accepted' && ACCEPTED.has(statusOf(fid))) || (filter === 'partial' && verdictOf?.(fid) === 'Partial');
  return (
    <div className="sheet" role="list" aria-label="Tear sheet">
      {GROUPS.map((g) => {
        const visible = g.fields.filter(show);
        if (!visible.length) return null;
        const st = groupState[g.id]?.state;
        const done = g.fields.filter((f) => ACCEPTED.has(statusOf(f))).length;
        return (
          <div key={g.id} role="presentation">
            <div className="grp-h">
              <span className="mono">{g.id}</span>{g.name}
              {g.stretch ? <Badge tone="outline">Stretch</Badge> : null}
              <span className="right">
                {st === 'running' ? <><span className="spinner" />Reading</> : st === 'waiting' ? 'Queued' : st === 'failed' ? <Badge tone="bad" icon="alert">Failed</Badge>
                  : answers && g.fields.some((f) => answers[f]) ? <span className="num">{done}/{g.fields.length} accepted</span> : null}
              </span>
            </div>
            {visible.map((fid) => {
              const f = FIELD[fid];
              const a = answers?.[fid];
              const status = statusOf(fid);
              const s = STATUS[status] || STATUS.pending;
              const loading = !a && (st === 'running' || st === 'waiting');
              const verdict = verdictOf?.(fid);
              const key = keyOf?.(fid);
              return (
                <div key={fid} ref={(el) => { rowRefs.current[fid] = el; }} className="frow" role="listitem" aria-current={selected === fid} tabIndex={0}
                  onClick={() => onSelect(fid, true)} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onSelect(fid, true); }}>
                  <span className={`st ${s.cls}`} title={s.hint}><Icon name={s.icon} /></span>
                  <div className="lab">
                    {f.label}
                    <small className={loading ? '' : s.cls}>{loading ? (st === 'running' ? 'Reading…' : 'Queued') : a ? s.label : ''}</small>
                  </div>
                  <div className="val">
                    {loading ? <div className="shimmer" style={{ width: `${40 + ((fid.charCodeAt(1) * 13) % 50)}%` }} /> : null}
                    {!loading && a ? <ValueView compact fid={fid} text={valueOf(fid)} empty={a.failed ? 'Not extracted' : status === 'rejected' ? 'Rejected; needs a value' : 'Not in this agreement'} /> : null}
                    {!loading && a ? (
                      <div className="meta">
                        {a.found && a.section ? <span className="cite" title={a.section}>§ {shortCite(a.section)}</span> : null}
                        {a.found && !a.failed ? <span>{a.confidence} confidence</span> : null}
                        {verdict ? <Badge tone={verdict === 'Correct' ? 'ok' : verdict === 'Partial' ? 'warn' : 'bad'}>{verdict === 'Partial' ? 'Partially right' : verdict}</Badge> : null}
                        {key && key.present === 'N' && !a.found ? null : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

// ---------- the clause ----------
function findQuote(text, quote) {
  const words = String(quote || '').split(/[^A-Za-z0-9$%]+/).filter(Boolean).slice(0, 90);
  if (words.length < 3) return null;
  const m = new RegExp(words.map((w) => w.replace(/\$/g, '\\$')).join('[^A-Za-z0-9$%]+'), 'i').exec(text);
  if (!m) return null;
  let a = m.index;
  let b = a + m[0].length;
  const q = String(quote).trim();
  const lead = (q.match(/^[^A-Za-z0-9$%\s]+/) || [''])[0];
  if (lead && text.slice(a - lead.length, a) === lead) a -= lead.length;
  const tail = (q.match(/[^A-Za-z0-9$%\s]+$/) || [''])[0];
  if (tail && text.slice(b, b + tail.length) === tail) b += tail.length;
  return [a, b];
}

function Clause({ text, span, context = 800 }) {
  const [full, setFull] = useState(false);
  useEffect(() => setFull(false), [text, span?.[0]]);
  const lo = full || !span ? 0 : Math.max(0, span[0] - context);
  const hi = full ? text.length : span ? Math.min(text.length, span[1] + context) : Math.min(text.length, 2600);
  const ref = useRef(null);
  useEffect(() => {
    const mk = ref.current?.querySelector('mark');
    const box = ref.current?.closest('.evid-scroll');
    if (mk && box) box.scrollTop = Math.max(0, mk.offsetTop - box.offsetTop - 120);
  }, [text, span, full]);
  return (
    <>
      <div className="clause" ref={ref}>
        {lo > 0 ? '… ' : ''}
        {span ? <>{text.slice(lo, span[0])}<mark>{text.slice(span[0], span[1])}</mark>{text.slice(span[1], hi)}</> : text.slice(lo, hi)}
        {hi < text.length ? ' …' : ''}
      </div>
      {lo > 0 || hi < text.length || full ? (
        <button type="button" className="btn sm" style={{ marginTop: 10 }} onClick={() => setFull((v) => !v)}>{full ? 'Show less' : `Show the whole section (${Math.max(1, Math.round(text.length / 1000))}k characters)`}</button>
      ) : null}
    </>
  );
}

const VERIFY = {
  verified: { tone: 'ok', icon: 'checkCircle', text: (w) => `Quote found word for word in ${w}.` },
  verified_other_section: { tone: 'warn', icon: 'alert', text: (w, cited) => `Quote found word for word in ${w}, not in the section cited (${shortCite(cited)}).` },
  not_found: { tone: 'bad', icon: 'xCircle', text: () => 'The quote was not found in the agreement. Treat this value with suspicion.' },
  too_short: { tone: 'warn', icon: 'alert', text: () => 'The quote is too short to check.' },
};

/** Why a field needs (or doesn't need) a person, in one line. */
export function reasonFor(a, status) {
  if (!a) return '';
  if (status === 'approved') return 'You approved this value.';
  if (status === 'edited') return 'You changed this value.';
  if (status === 'rejected') return 'You marked the model’s value wrong. Enter the right value or leave it blank.';
  if (a.failed) return 'The model call for this field group failed. Retry the group or fill it in.';
  if (!a.found) return 'The model found no such term. Absence can’t be proven with a quote, so confirm it.';
  if (a.check === 'verified' && a.confidence === 'high') return 'Auto-accepted: the quote is in the cited section and the model is confident.';
  if (a.check === 'verified') return `The quote checks out, but the model’s confidence is ${a.confidence}. Check the value against the clause.`;
  if (a.check === 'verified_other_section') return 'The quote is real but sits in a different section than cited. Check the value and the citation.';
  return 'The quote could not be found in the agreement. Check the value carefully.';
}

/** The evidence for one answer, split into a fixed top (the check result and where) and a scrolling body (the clause). */
function evidenceParts(doc, byLabel, a) {
  if (!a) return { body: <div className="empty"><Icon name="file" /><b>No answer yet</b><div>The clause appears here when the field is extracted.</div></div> };
  if (a.failed) return { top: <div className="verify bad"><Icon name="alert" /><div>The model call failed: <span>{a.note}</span></div></div> };
  if (!a.found) return { body: a.note ? <div className="note" style={{ marginTop: 0 }}><b>Model note.</b> {a.note}</div> : <p className="muted">No clause to show.</p> };
  const where = a.where === 'preamble' ? 'the preamble' : a.where ? `Section ${a.where}` : '';
  const v = VERIFY[a.check] || VERIFY.not_found;
  const sec = a.where && a.where !== 'preamble' ? byLabel[a.where] : byLabel[citedSectionLabels(a.section)[0]];
  const text = a.where === 'preamble' ? doc.preBody || '' : sec?.text || '';
  const span = ['verified', 'verified_other_section'].includes(a.check) && text ? findQuote(text, a.quote) : null;
  return {
    top: (
      <>
        <div className={`verify ${v.tone}`}><Icon name={v.icon} /><div>{v.text(where, a.section)}</div></div>
        <p className="doc-sec">{a.where === 'preamble' ? 'Preamble and title page' : sec ? `Section ${sec.label} · ${sec.title}${sec.page ? ` · page ${sec.page}` : ''}` : 'Cited section not found in the parsed agreement'}</p>
      </>
    ),
    body: (
      <>
        {text ? <Clause text={text} span={span} /> : null}
        {a.section && shortCite(a.section) !== a.section ? <div className="note"><b>Cited.</b> {a.section}</div> : null}
        {a.note ? <div className="note"><b>Model note.</b> {a.note}</div> : null}
      </>
    ),
  };
}

function useBrowse(doc) {
  const [q, setQ] = useState('');
  const [label, setLabel] = useState('');
  const [at, setAt] = useState(null);
  const hits = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!doc || needle.length < 3) return [];
    const out = [];
    for (const s of doc.sections) {
      const low = s.text.toLowerCase();
      for (let i = low.indexOf(needle); i !== -1 && out.length < 60; i = low.indexOf(needle, i + needle.length)) out.push({ s, i });
      if (out.length >= 60) break;
    }
    return out;
  }, [q, doc]);
  return { q, setQ, label, setLabel, at, setAt, hits };
}

function browseParts(doc, b, onClose) {
  const sec = doc.sections.find((s) => s.label === b.label);
  const n = b.q.trim().length;
  return {
    top: (
      <div className="browse-tools">
        <input className="input" type="search" placeholder="Search the agreement" value={b.q} autoFocus onChange={(e) => { b.setQ(e.target.value); b.setLabel(''); }} aria-label="Search the agreement" />
        <select className="select" value={b.label} onChange={(e) => { b.setLabel(e.target.value); b.setAt(null); b.setQ(''); }} aria-label="Go to section">
          <option value="">Go to section…</option>
          {doc.sections.map((s) => <option key={s.label} value={s.label}>{s.label} {s.title}</option>)}
        </select>
        <button type="button" className="icon-btn" title="Back to the evidence" onClick={onClose}><Icon name="x" /></button>
      </div>
    ),
    body: sec ? (
      <><p className="doc-sec">Section {sec.label} · {sec.title}{sec.page ? ` · page ${sec.page}` : ''}</p><Clause text={sec.text} span={b.at} /></>
    ) : n >= 3 ? (
      b.hits.length ? (
        <div className="hits">
          <p className="muted" style={{ margin: '0 0 6px', fontSize: 12.5 }}>{b.hits.length >= 60 ? 'First 60 matches' : `${b.hits.length} match${b.hits.length === 1 ? '' : 'es'}`}</p>
          {b.hits.map(({ s, i }, k) => (
            <button key={k} type="button" onClick={() => { b.setLabel(s.label); b.setAt([i, i + n]); }}>
              <b>§{s.label}</b>…{s.text.slice(Math.max(0, i - 60), i)}<mark>{s.text.slice(i, i + n)}</mark>{s.text.slice(i + n, i + n + 80)}…
            </button>
          ))}
        </div>
      ) : <p className="muted">No matches.</p>
    ) : <p className="muted" style={{ fontSize: 13 }}>Search for a term, or jump to any of the {doc.sections.length} sections.</p>,
  };
}

/**
 * The right-hand panel. mode "live": value + approve / edit / reject. mode "eval": value + answer key + grade.
 */
export function Inspector({ doc, fid, answer, status, value, onAction, onNav, onRetry, mode = 'live', keyData, verdict, graderNote, sourceUrl, sourceLabel, onClose, readOnly }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [browse, setBrowse] = useState(false);
  useEffect(() => { setEditing(false); setBrowse(false); }, [fid]);
  useEffect(() => {
    const go = () => { if (!readOnly && answer) { setDraft(value || ''); setEditing(true); } };
    window.addEventListener('tsa:edit', go);
    return () => window.removeEventListener('tsa:edit', go);
  }, [readOnly, answer, value]);
  const byLabel = useMemo(() => Object.fromEntries((doc?.sections || []).map((x) => [x.label, x])), [doc]);
  const b = useBrowse(doc);
  const f = FIELD[fid];
  if (!f) return null;
  const s = STATUS[status] || STATUS.pending;
  const parts = !doc ? { body: <div className="empty"><span className="spinner" /><b>Reading the agreement</b></div> } : browse ? browseParts(doc, b, () => setBrowse(false)) : evidenceParts(doc, byLabel, answer);
  const group = GROUPS.find((g) => g.id === f.group);
  const save = () => { onAction(fid, 'edited', draft.trim()); setEditing(false); };
  return (
    <aside className="insp" aria-label="Field inspector">
      <div className="insp-h">
        <div className="row1">
          <div style={{ minWidth: 0 }}>
            <div className="ttl">{f.label}</div>
            <div className="muted" style={{ fontSize: 12.5 }}><span className="mono">{fid}</span> · {group?.name}</div>
          </div>
          <div className="nav-btns">
            {onNav ? <><button type="button" className="icon-btn" title="Previous field (K)" onClick={() => onNav(-1)}><Icon name="chevronDown" className="up" /></button><button type="button" className="icon-btn" title="Next field (J)" onClick={() => onNav(1)}><Icon name="chevronDown" /></button></> : null}
            {onClose ? <button type="button" className="icon-btn" title="Close" onClick={onClose}><Icon name="x" /></button> : null}
          </div>
        </div>
        {answer ? <div className="row2"><Badge tone={s.tone} icon={s.icon}>{s.label}</Badge>{verdict ? <Badge tone={verdict === 'Correct' ? 'ok' : verdict === 'Partial' ? 'warn' : 'bad'}>{verdict === 'Partial' ? 'Graded partially right' : `Graded ${verdict.toLowerCase()}`}</Badge> : null}</div> : null}
      </div>
      <div className="insp-b">
        {answer ? (
          <section className="valbox">
            <div className="lbl">{mode === 'eval' ? 'Model answer' : status === 'edited' ? 'Your value' : 'Extracted value'}</div>
            {editing ? (
              <>
                <textarea className="input" rows={Math.min(10, Math.max(3, String(draft).split('\n').length + 1))} value={draft} autoFocus onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Escape') setEditing(false); if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(); }} />
                <div className="acts"><Button size="sm" variant="primary" icon="check" onClick={save}>Save value</Button><Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button><span className="muted hide-sm" style={{ fontSize: 12 }}>⌘ Enter to save</span></div>
              </>
            ) : (
              <div className="big"><ValueView fid={fid} text={value} empty={answer.failed ? 'Not extracted' : status === 'rejected' ? 'No value yet' : 'Not in this agreement'} /></div>
            )}
            {mode === 'live' && !editing ? <p className="why">{reasonFor(answer, status)}</p> : null}
            {mode === 'live' && !readOnly && !editing && answer.failed && status === 'failed' ? (
              <div className="acts">
                {onRetry ? <Button size="sm" variant="primary" icon="refresh" onClick={onRetry}>Retry failed groups</Button> : null}
                <Button size="sm" icon="edit" onClick={() => { setDraft(''); setEditing(true); }}>Enter the value</Button>
              </div>
            ) : null}
            {mode === 'live' && !readOnly && !editing && !(answer.failed && status === 'failed') ? (
              <div className="acts">
                {status !== 'approved' ? <Button size="sm" variant={isOpen(status) ? 'primary' : ''} icon="check" onClick={() => onAction(fid, 'approved')}>{status === 'absent' ? 'Confirm absent' : 'Approve'}</Button> : null}
                <Button size="sm" icon="edit" onClick={() => { setDraft(value || ''); setEditing(true); }}>Edit</Button>
                {status !== 'rejected' ? <Button size="sm" icon="x" onClick={() => onAction(fid, 'rejected')}>Reject</Button> : null}
                {['approved', 'edited', 'rejected'].includes(status) ? <Button size="sm" variant="ghost" icon="refresh" onClick={() => onAction(fid, 'reset')}>Undo</Button> : null}
              </div>
            ) : null}
            {mode === 'eval' && keyData ? (
              <div className="keybox"><div className="lbl">Answer key{keyData.section ? ` · ${keyData.section}` : ''}</div>{keyData.present === 'N' ? 'Not in this agreement' : keyData.value || '–'}{keyData.notes ? <div className="muted" style={{ marginTop: 4, fontSize: 12.5 }}>{keyData.notes}</div> : null}</div>
            ) : null}
            {mode === 'eval' && graderNote ? <div className="note"><b>Grader.</b> {graderNote}</div> : null}
          </section>
        ) : null}
        <section className="evid">
          <div className="evid-top">
            <div className="evid-h">
              <span className="lbl">{browse ? 'Agreement' : 'Evidence'}</span>
              {!browse && doc ? <button type="button" className="btn sm ghost" onClick={() => setBrowse(true)}><Icon name="search" />Search the agreement</button> : null}
            </div>
            {parts.top}
          </div>
          <div className="evid-scroll">{parts.body}</div>
        </section>
      </div>
      <div className="insp-f">
        <span>{doc ? `${doc.sections.length} sections${doc.stats?.pages ? ` · ${doc.stats.pages} pages` : ''}` : ''}</span>
        {sourceUrl ? <a href={sourceUrl} target="_blank" rel="noopener noreferrer">{sourceLabel || 'Open the filing'} <Icon name="ext" size={12} /></a> : <span>{sourceLabel}</span>}
      </div>
    </aside>
  );
}

/** Wide screens: the inspector sits beside the sheet. Narrow screens: it slides up when a field is opened. */
export function useNarrow(px = 1180) {
  const q = `(max-width: ${px}px)`;
  const [n, setN] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setN(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [q]);
  return n;
}
