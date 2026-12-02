import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ago, fmtDate, int, kchars, plural, secs, usd } from '../lib/format.js';
import { copyTsv, toCsv, toXlsx } from '../lib/export.js';
import { cancel, confirmAndRun, isRunning, rerun, retryFailed, review } from '../lib/jobs.js';
import { Link, navigate } from '../lib/router.js';
import { FIELDS, GROUPS, MODEL, MODELS } from '../lib/schema.js';
import { counts, fieldStatus, finalValue, load, remove, subscribe } from '../lib/store.js';
import { Icon } from '../ui/icons.jsx';
import { Badge, Button, Menu, Segmented, useTitle, useToast } from '../ui/kit.jsx';
import { Inspector, TearSheet, isOpen, useNarrow } from '../ui/sheet.jsx';

export function useAnalysis(id) {
  const [state, setState] = useState({ a: undefined, v: 0 });
  useEffect(() => {
    let live = true;
    // The store updates analyses in place; hand React a fresh copy on every change so memoised values recompute.
    const copy = (a) => (a ? { ...a, answers: { ...a.answers }, review: { ...a.review }, groups: { ...a.groups } } : null);
    load(id).then((a) => live && setState({ a: copy(a), v: 0 }));
    const un = subscribe((changed) => { if (changed === id) load(id).then((a) => live && setState((s) => ({ a: copy(a), v: s.v + 1 }))); });
    return () => { live = false; un(); };
  }, [id]);
  return state.a;
}

const ORDER = FIELDS.map((f) => f.id);
const GROUP_NAME = Object.fromEntries(GROUPS.map((g) => [g.id, g.name]));

function Kpi({ label, value, sub, sw, bar }) {
  return (
    <div className="kpi">
      <div className="k">{sw ? <i className="sw" style={{ background: sw }} /> : null}{label}</div>
      <div className="v">{value}{sub ? <small>{sub}</small> : null}</div>
      {bar ? <div className="bar">{bar.map(([w, c], i) => <i key={i} style={{ width: `${w * 100}%`, background: c }} />)}</div> : null}
    </div>
  );
}

function Pipeline({ a }) {
  return (
    <div className="pipeline">
      {GROUPS.map((g) => {
        const s = a.groups?.[g.id] || {};
        const st = s.state || 'waiting';
        return (
          <div key={g.id} className={`pipe ${st === 'running' ? 'run' : st === 'done' ? 'done' : st === 'failed' ? 'fail' : ''}`} title={s.error || ''}>
            <div className="t"><span className="mono">{g.id}</span>{g.name}</div>
            <div className="s">
              {st === 'running' ? <><span className="spinner" />Reading {kchars(s.chars)} chars</> : null}
              {st === 'waiting' ? 'Queued' : null}
              {st === 'done' ? <><Icon name="check" size={13} />{secs(s.ms)}</> : null}
              {st === 'failed' ? <><Icon name="alert" size={13} />Failed</> : null}
              {st === 'stopped' ? 'Stopped' : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function RunLog({ a }) {
  const rows = GROUPS.map((g) => ({ g, s: a.groups?.[g.id] || {} }));
  const tot = rows.reduce((t, { s }) => ({ chars: t.chars + (s.chars || 0), inT: t.inT + (s.inputTokens || 0), outT: t.outT + (s.outputTokens || 0), cost: t.cost + (s.cost || 0), ms: Math.max(t.ms, s.ms || 0) }), { chars: 0, inT: 0, outT: 0, cost: 0, ms: 0 });
  const wall = a.startedAt && a.finishedAt ? Date.parse(a.finishedAt) - Date.parse(a.startedAt) : null;
  return (
    <>
      <div className="card scroll-x">
        <table className="table">
          <thead><tr><th>Field group</th><th className="r">Fields</th><th className="r">Excerpts</th><th className="r">Characters</th><th>Status</th><th className="r">Time</th><th className="r hide-sm">Tokens in</th><th className="r hide-sm">Tokens out</th><th className="r">Cost</th><th className="r hide-sm">Calls</th></tr></thead>
          <tbody>
            {rows.map(({ g, s }) => (
              <tr key={g.id}>
                <td><span className="mono muted">{g.id}</span> {g.name}{s.truncated ? <> <Badge tone="warn" title="An excerpt was cut to fit the 90,000-character budget">Truncated</Badge></> : null}</td>
                <td className="r num">{g.fields.length}</td>
                <td className="r num">{s.excerpts ?? '–'}{s.omitted ? <span className="muted"> (+{s.omitted} left out)</span> : null}</td>
                <td className="r num">{int(s.chars)}</td>
                <td>{s.state === 'done' ? <Badge tone="ok" icon="check">Done</Badge> : s.state === 'failed' ? <Badge tone="bad" icon="alert" title={s.error}>Failed</Badge> : s.state === 'running' ? <Badge tone="info"><span className="spinner" />Running</Badge> : <Badge>{s.state || 'Not run'}</Badge>}</td>
                <td className="r num">{secs(s.ms)}</td>
                <td className="r num hide-sm">{int(s.inputTokens)}</td>
                <td className="r num hide-sm">{int(s.outputTokens)}</td>
                <td className="r num">{s.cost != null ? usd(s.cost, 3) : '–'}</td>
                <td className="r num hide-sm">{s.attempts ?? '–'}</td>
              </tr>
            ))}
            <tr>
              <td><b>Total</b></td><td className="r num">{FIELDS.length}</td><td /><td className="r num">{int(tot.chars)}</td><td />
              <td className="r num" title="Wall-clock time; the groups run in parallel">{secs(wall)}</td>
              <td className="r num hide-sm">{int(tot.inT)}</td><td className="r num hide-sm">{int(tot.outT)}</td><td className="r num"><b>{usd(tot.cost, 3)}</b></td><td className="hide-sm" />
            </tr>
          </tbody>
        </table>
      </div>
      <div className="prose" style={{ marginTop: 14, fontSize: 13 }}>
        <p>Model: <b>{MODEL[a.model]?.name}</b> ({MODEL[a.model]?.modelId}) through OpenRouter, medium reasoning effort, strict JSON schema output. Prompt: <span className="mono">prompts/extract_group.md</span>. Each group gets its own excerpt pack of up to 90,000 characters: the sections whose titles match the group, the defined terms it depends on, and the passages where those terms are used.</p>
        <p>Every quote is then checked in this browser against the full agreement. A field is auto-accepted only when its quote is found word for word in the cited section and the model reports high confidence.</p>
      </div>
    </>
  );
}

function Provenance({ a }) {
  const s = a.source || {};
  const d = a.doc;
  const sent = d ? Object.values(a.groups || {}).reduce((t, g) => t + (g.chars || 0), 0) : 0;
  return (
    <div className="two" style={{ alignItems: 'start' }}>
      <div className="card">
        <div className="card-h"><Icon name={s.type === 'edgar' ? 'bank' : 'upload'} size={16} /><h3>{s.type === 'edgar' ? 'Found on SEC EDGAR' : 'Uploaded file'}</h3></div>
        <div className="card-b prose" style={{ fontSize: 13.5 }}>
          {s.type === 'edgar' ? (
            <>
              <p><b>{s.entity}</b> · CIK {String(s.cik || '').replace(/^0+/, '')}</p>
              <p><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title || 'Exhibit'}</a>{s.dated ? `, dated ${s.dated}` : ''}. {s.exhibit} to a {s.form} filed {fmtDate(s.filed)}{s.agent ? `; ${s.agent}, agent` : ''}.</p>
              {s.search ? <p>The agent searched {plural(s.search.filingsMatched, 'filing')} from {fmtDate(s.search.from)} to {fmtDate(s.search.to)}, kept {plural(s.search.exhibits, 'EX-10 exhibit')}, and read the title pages of the newest {s.search.read} to pick this one.</p> : null}
              {s.laterAmendments?.length ? (
                <div className="alert warn" style={{ marginTop: 6 }}><Icon name="alert" /><div>Filed after this agreement and not applied here: {s.laterAmendments.map((x, i) => <span key={x.id}>{i ? '; ' : ''}<a href={x.url} target="_blank" rel="noopener noreferrer">{x.title || 'Amendment'}</a> ({fmtDate(x.filed)})</span>)}.</div></div>
              ) : <p>No later amendment was found among the exhibits read.</p>}
              {s.cik ? <p><Link to={`/company/${s.cik}?name=${encodeURIComponent(s.entity || '')}`}>See every exhibit the agent read</Link></p> : null}
            </>
          ) : (
            <>
              <p><b>{s.fileName}</b> · {(s.fileSize / 1e6).toFixed(1)} MB · {s.fileKind === 'pdf' ? 'PDF' : s.fileKind === 'html' ? 'HTML' : 'Text'}</p>
              <p>Read in your browser. Only the excerpt pack for each field group is sent to the model; the file itself is never uploaded.</p>
            </>
          )}
        </div>
      </div>
      <div className="card">
        <div className="card-h"><Icon name="book" size={16} /><h3>What the agent read</h3></div>
        <div className="card-b">
          {d ? (
            <table className="table">
              <tbody>
                {d.stats?.pages ? <tr><td>Pages</td><td className="r num">{int(d.stats.pages)}</td></tr> : null}
                <tr><td>Characters</td><td className="r num">{int(d.stats?.chars)}</td></tr>
                <tr><td>Numbered sections</td><td className="r num">{int(d.sections.length)}</td></tr>
                <tr><td>Defined terms</td><td className="r num">{int(d.definitions?.length ?? d.stats?.definitions)}</td></tr>
                <tr><td>Sent to the model, all groups</td><td className="r num">{sent ? `${int(sent)} (${Math.round((100 * sent) / d.stats.chars)}% of the length)` : '–'}</td></tr>
              </tbody>
            </table>
          ) : <p className="muted">Reading…</p>}
        </div>
      </div>
    </div>
  );
}

export function Analysis({ id, status, focus }) {
  const a = useAnalysis(id);
  const toast = useToast();
  const narrow = useNarrow();
  const [tab, setTab] = useState('sheet');
  const [filter, setFilter] = useState('all');
  const [sel, setSel] = useState(focus || null);
  const [drawer, setDrawer] = useState(false);
  const [scrollKey, setScrollKey] = useState(0);
  const touched = useRef(Boolean(focus));
  const sheetRef = useRef(null);
  useEffect(() => { if (focus) { setSel(focus); touched.current = true; } }, [focus]);
  useTitle(a?.title);

  const statusOf = useCallback((fid) => (a ? fieldStatus(a, fid) : 'pending'), [a]);
  const valueOf = useCallback((fid) => (a ? finalValue(a, fid) : ''), [a]);
  const visible = useMemo(() => ORDER.filter((fid) => filter === 'all' || (filter === 'open' ? isOpen(statusOf(fid)) : ['auto', 'approved', 'edited'].includes(statusOf(fid)))), [filter, statusOf]);
  const firstOpen = useMemo(() => ORDER.find((fid) => isOpen(statusOf(fid))), [statusOf]);

  // Until the reader picks a field, point the inspector at the first field that needs a person.
  useEffect(() => {
    if (!a || touched.current) return;
    if (a.status === 'done') setSel(firstOpen || 'A1');
    else if (!sel) setSel('A1');
  }, [a, a?.status, firstOpen, sel]);

  const pick = useCallback((fid, byUser) => {
    if (byUser) touched.current = true;
    setSel(fid);
    if (byUser && narrow) setDrawer(true);
  }, [narrow]);
  const move = useCallback((d) => {
    const list = visible.length ? visible : ORDER;
    const i = list.indexOf(sel);
    const next = list[Math.max(0, Math.min(list.length - 1, (i < 0 ? 0 : i) + d))];
    touched.current = true;
    setSel(next);
    setScrollKey((k) => k + 1);
  }, [visible, sel]);

  const act = useCallback(async (fid, action, value) => {
    await review(id, fid, action === 'reset' ? 'reset' : action, value);
    toast(action === 'approved' ? 'Approved' : action === 'edited' ? 'Value saved' : action === 'rejected' ? 'Marked rejected' : 'Review undone', action === 'rejected' ? 'x' : 'check');
    if (action === 'reset') return;
    // Review flow: go on to the next field that still needs a person.
    const after = [...ORDER.slice(ORDER.indexOf(fid) + 1), ...ORDER.slice(0, ORDER.indexOf(fid))];
    const latest = await load(id);
    const next = after.find((f) => isOpen(fieldStatus(latest, f)));
    if (next) { touched.current = true; setSel(next); setScrollKey((k) => k + 1); }
  }, [id, toast]);

  useEffect(() => {
    if (tab !== 'sheet') return undefined;
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      const running = a && (a.status === 'reading' || a.status === 'extracting');
      if (e.key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (running || !a?.answers?.[sel]) return;
      else if (e.key === 'a') act(sel, 'approved');
      else if (e.key === 'r') act(sel, 'rejected');
      else if (e.key === 'e') { e.preventDefault(); window.dispatchEvent(new CustomEvent('tsa:edit')); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab, sel, a, act, move]);

  if (a === undefined) return <div className="page"><div className="empty"><span className="spinner" /></div></div>;
  if (a === null) return <div className="page"><div className="empty"><Icon name="file" /><b>Analysis not found</b><div>Analyses are saved in the browser that ran them.</div><Link to="/">Start a new analysis</Link></div></div>;

  const c = counts(a);
  const running = a.status === 'reading' || a.status === 'extracting';
  const found = Object.values(a.answers || {}).filter((x) => x.found && !x.failed);
  const verified = found.filter((x) => x.check === 'verified').length;
  const cost = Object.values(a.groups || {}).reduce((t, g) => t + (g.cost || 0), 0);
  const wall = a.startedAt && a.finishedAt ? Date.parse(a.finishedAt) - Date.parse(a.startedAt) : null;
  const failedGroups = Object.entries(a.groups || {}).filter(([, g]) => g.state === 'failed' || g.state === 'stopped');
  const answered = FIELDS.length - c.pending;
  const s = a.source || {};
  const canRun = status?.extraction && !running;
  const reviewed = c.approved + c.edited + c.rejected;

  const doExport = async (kind) => {
    try {
      if (kind === 'xlsx') { await toXlsx(a); toast('Excel file downloaded', 'download'); }
      if (kind === 'csv') { toCsv(a); toast('CSV downloaded', 'download'); }
      if (kind === 'copy') { await copyTsv(a); toast('Copied. Paste into Excel or Sheets', 'copy'); }
    } catch { toast('Export failed', 'alert'); }
  };
  const startReview = () => {
    setTab('sheet');
    setFilter('open');
    if (firstOpen) { touched.current = true; setSel(firstOpen); if (narrow) setDrawer(true); }
    sheetRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };
  const inspector = sel ? (
    <Inspector doc={a.doc} fid={sel} answer={a.answers?.[sel]} status={statusOf(sel)} value={valueOf(sel)} onAction={act} onNav={move} readOnly={running} onRetry={status?.extraction ? () => retryFailed(a.id) : null}
      sourceUrl={s.type === 'edgar' ? s.url : null} sourceLabel={s.type === 'edgar' ? 'Open on SEC EDGAR' : s.fileName} onClose={narrow ? () => setDrawer(false) : null} />
  ) : null;

  return (
    <>
      <div className="topbar">
        <div className="crumbs"><Link to="/analyses">Analyses</Link><Icon name="chevronRight" size={14} /><b>{a.title}</b></div>
        <div className="actions">
          {running && a.status === 'extracting' ? <Button icon="stop" onClick={() => cancel(a.id)}>Stop</Button> : null}
          <Menu button={({ toggle }) => <Button icon="refresh" disabled={!canRun || !a.doc} onClick={toggle}><span className="hide-sm">Re-run</span></Button>}>
            {MODELS.map((m) => <button key={m.id} type="button" onClick={() => rerun(a.id, m.id)}><Icon name="cpu" /><span>{m.name}<small>{m.provider}{m.id === a.model ? ' · current' : ''}</small></span></button>)}
          </Menu>
          <Menu button={({ toggle }) => <Button variant="primary" icon="download" disabled={!answered} onClick={toggle}>Export<Icon name="chevronDown" /></Button>}>
            <button type="button" onClick={() => doExport('xlsx')}><Icon name="file" /><span>Excel workbook<small>Tear sheet plus a source sheet</small></span></button>
            <button type="button" onClick={() => doExport('csv')}><Icon name="list" /><span>CSV</span></button>
            <button type="button" onClick={() => doExport('copy')}><Icon name="copy" /><span>Copy as table<small>Paste into a spreadsheet</small></span></button>
            <hr />
            <button type="button" onClick={async () => { if (window.confirm('Delete this analysis from this browser?')) { await remove(a.id); navigate('/analyses'); } }}><Icon name="trash" /><span>Delete analysis</span></button>
          </Menu>
        </div>
      </div>
      <div className="page">
        <div className="a-head">
          <div>
            <h1 className="title">{a.title}</h1>
            <div className="meta-row">
              <span><Icon name="file" />{a.meta?.document}{a.meta?.dated && !/not stated/.test(a.meta.dated) ? `, dated ${fmtDate(a.meta.dated)}` : ''}</span>
              {s.agent ? <span><Icon name="bank" />{s.agent}</span> : null}
              {s.type === 'edgar' ? <span><Icon name="link" /><a href={s.url} target="_blank" rel="noopener noreferrer">{s.form} {s.exhibit}, filed {fmtDate(s.filed)}</a></span> : <span><Icon name="upload" />{s.fileName}</span>}
              <span><Icon name="cpu" />{MODEL[a.model]?.name}</span>
              <span><Icon name="clock" />{running ? 'Running now' : `Updated ${ago(a.updatedAt)}`}</span>
            </div>
          </div>
        </div>

        <div style={{ display: 'grid', gap: 10, marginTop: 16 }}>
          {a.status === 'failed' ? <div className="alert bad"><Icon name="alert" /><div className="grow"><b>The analysis didn’t finish.</b> {a.error}</div>{a.doc ? <Button size="sm" onClick={() => rerun(a.id, a.model)} disabled={!status?.extraction}>Try again</Button> : null}</div> : null}
          {a.status === 'needs-confirm' ? <div className="alert warn"><Icon name="alert" /><div className="grow">{a.stage} Check the document, then run the extraction anyway if it is right.</div><Button size="sm" variant="primary" disabled={!status?.extraction} onClick={() => confirmAndRun(a.id)}>Run anyway</Button></div> : null}
          {failedGroups.length && !running && a.status !== 'failed' ? <div className="alert bad"><Icon name="alert" /><div className="grow">{plural(failedGroups.length, 'field group')} did not complete ({failedGroups.map(([g]) => GROUP_NAME[g]).join(', ')}).{failedGroups[0][1].error ? ` ${failedGroups[0][1].error}` : ''} Retry, or fill those fields in yourself.</div><Button size="sm" disabled={!status?.extraction} onClick={() => retryFailed(a.id)}>Retry</Button></div> : null}
          {s.laterAmendments?.length ? <div className="alert warn"><Icon name="alert" /><div>{plural(s.laterAmendments.length, 'amendment')} filed after this agreement {s.laterAmendments.length === 1 ? 'is' : 'are'} not applied: {s.laterAmendments.map((x, i) => <span key={x.id}>{i ? '; ' : ''}<a href={x.url} target="_blank" rel="noopener noreferrer">{x.title || 'Amendment'}</a> ({fmtDate(x.filed)})</span>)}. Pricing, covenants or baskets may have changed.</div></div> : null}
        </div>

        {!a.doc ? (
          <div className="card" style={{ marginTop: 18 }}>
            <div className="empty">{a.status === 'failed' ? <Icon name="alert" /> : <span className="spinner" style={{ width: 22, height: 22, color: 'var(--brand)' }} />}<b>{a.status === 'failed' ? 'Could not read the document' : a.stage}</b><div>{s.type === 'edgar' ? 'Credit agreements run 150 to 300 pages; this takes a few seconds.' : 'Reading the file in your browser.'}</div></div>
          </div>
        ) : (
          <>
            <div className="kpis">
              <Kpi label="Auto-accepted" sw="var(--ok)" value={c.auto} sub={`of ${c.total}`} bar={[[c.auto / c.total, 'var(--ok)'], [(c.approved + c.edited) / c.total, 'var(--info)'], [c.open / c.total, 'var(--warn)']]} />
              <Kpi label="Needs a person" sw="var(--warn)" value={c.open} sub={c.absent ? `incl. ${c.absent} absent` : ''} />
              <Kpi label="Reviewed by you" sw="var(--info)" value={reviewed} sub={c.open + reviewed ? `of ${c.open + reviewed}` : ''} />
              <Kpi label="Quotes verified" value={`${verified}/${found.length}`} sub="in cited section" />
              <Kpi label="Run" value={running ? <span className="spinner" style={{ width: 18, height: 18 }} /> : secs(wall)} sub={cost ? usd(cost) : ''} />
            </div>
            {running || failedGroups.length ? <Pipeline a={a} /> : null}
            {a.status === 'done' && !running ? (
              c.open ? (
                <div className="cta"><Icon name="review" size={18} /><div className="grow"><b>{plural(c.open, 'field')} {c.open === 1 ? 'needs' : 'need'} a person.</b> Each opens beside its clause; approve, edit or reject, and the next one comes up.</div><Button variant="primary" icon="play" onClick={startReview}>Start review</Button></div>
              ) : (
                <div className="cta done"><Icon name="checkCircle" size={18} /><div className="grow"><b>Review complete.</b> Every field is accepted or reviewed. Export the tear sheet when you’re ready.</div><Button icon="download" onClick={() => doExport('xlsx')}>Export to Excel</Button></div>
              )
            ) : null}

            <div className="tabs" role="tablist" ref={sheetRef}>
              {[['sheet', 'Tear sheet'], ['source', 'Source & provenance'], ['log', 'Run log']].map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}
            </div>

            {tab === 'sheet' ? (
              <>
                <div className="sheet-tools">
                  <Segmented label="Filter" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All', n: c.total }, { value: 'open', label: 'Needs a person', n: c.open }, { value: 'accepted', label: 'Accepted', n: c.auto + c.approved + c.edited }]} />
                  <span className="muted hide-sm" style={{ fontSize: 12.5 }}><span className="kbd">J</span> <span className="kbd">K</span> move · <span className="kbd">A</span> approve · <span className="kbd">E</span> edit · <span className="kbd">R</span> reject</span>
                </div>
                <div className="split">
                  {visible.length || running ? (
                    <TearSheet answers={a.answers} statusOf={statusOf} valueOf={valueOf} selected={sel} onSelect={pick} filter={filter} groupState={a.groups} scrollKey={scrollKey} />
                  ) : <div className="card"><div className="empty"><Icon name="checkCircle" /><b>Nothing waiting on you</b><div>Every field is accepted or reviewed.</div></div></div>}
                  {!narrow ? inspector : null}
                </div>
                {narrow && drawer && inspector ? <><div className="drawer-scrim" onClick={() => setDrawer(false)} /><div className="drawer-wrap">{inspector}</div></> : null}
              </>
            ) : null}
            {tab === 'source' ? <Provenance a={a} /> : null}
            {tab === 'log' ? <RunLog a={a} /> : null}
          </>
        )}
      </div>
    </>
  );
}

export { isRunning };
