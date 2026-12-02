import { useCallback, useEffect, useMemo, useState } from 'react';
import { fmtDate, pct, usd } from '../lib/format.js';
import { Link, navigate } from '../lib/router.js';
import { DEFAULT_MODEL, FIELDS, MODEL, MODELS } from '../lib/schema.js';
import { Icon } from '../ui/icons.jsx';
import { Segmented, useTitle } from '../ui/kit.jsx';
import { Inspector, TearSheet, useNarrow } from '../ui/sheet.jsx';

const ORDER = FIELDS.map((f) => f.id);

export function EvalSheet({ slug, model = DEFAULT_MODEL, focus }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [sel, setSel] = useState(focus || 'A1');
  const [filter, setFilter] = useState('all');
  const [drawer, setDrawer] = useState(false);
  const [scrollKey, setScrollKey] = useState(0);
  const narrow = useNarrow();
  useEffect(() => { setD(null); fetch(`/eval/${slug}.json`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(setD).catch(setErr); }, [slug]);
  useEffect(() => { if (focus) setSel(focus); }, [focus]);
  useTitle(d ? `${d.company} (evaluation)` : 'Evaluation');
  const run = d?.runs?.[MODEL[model] ? model : DEFAULT_MODEL];
  const doc = useMemo(() => (d ? { ...d.doc } : null), [d]);
  const statusOf = useCallback((fid) => {
    const x = run?.answers?.[fid];
    if (!x) return 'pending';
    if (!x.found) return 'absent';
    return x.route === 'auto' ? 'auto' : 'review';
  }, [run]);
  const valueOf = useCallback((fid) => { const x = run?.answers?.[fid]; return x?.found ? x.value : ''; }, [run]);
  const verdictOf = useCallback((fid) => run?.answers?.[fid]?.verdict, [run]);
  const move = useCallback((dlt) => {
    const list = filter === 'partial' ? ORDER.filter((f) => verdictOf(f) === 'Partial') : ORDER;
    const i = list.indexOf(sel);
    setSel(list[Math.max(0, Math.min(list.length - 1, (i < 0 ? 0 : i) + dlt))]);
    setScrollKey((k) => k + 1);
  }, [filter, sel, verdictOf]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (e.key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      if (e.key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [move]);
  if (err) return <div className="page"><div className="empty"><Icon name="alert" /><b>Couldn’t load this evaluation</b><Link to="/evals">Back to evaluations</Link></div></div>;
  if (!d || !run) return <div className="page"><div className="empty"><span className="spinner" /></div></div>;
  const answers = Object.values(run.answers);
  const score = answers.reduce((t, x) => t + (x.verdict === 'Correct' ? 1 : x.verdict === 'Partial' ? 0.5 : 0), 0) / answers.length;
  const partials = answers.filter((x) => x.verdict === 'Partial').length;
  const auto = answers.filter((x) => x.route === 'auto').length;
  const found = answers.filter((x) => x.found);
  const setModel = (m) => navigate(`/evals/${slug}?model=${m}${sel ? `&field=${sel}` : ''}`, { replace: true });
  const a = run.answers[sel];
  const inspector = (
    <Inspector mode="eval" doc={doc} fid={sel} answer={a} status={statusOf(sel)} value={valueOf(sel)} onNav={move} readOnly
      keyData={d.key?.[sel]} verdict={a?.verdict} graderNote={a?.graderNote} sourceUrl={d.url} sourceLabel="Open on SEC EDGAR" onClose={narrow ? () => setDrawer(false) : null} />
  );

  return (
    <>
      <div className="topbar"><div className="crumbs"><Link to="/evals">Evaluations</Link><Icon name="chevronRight" size={14} /><b>{d.company}</b></div></div>
      <div className="page">
        <div className="a-head">
          <div>
            <h1 className="title">{d.company}</h1>
            <div className="meta-row">
              <span><Icon name="file" />{d.document}, dated {fmtDate(d.dated)}</span>
              {d.agent ? <span><Icon name="bank" />{d.agent}</span> : null}
              <span><Icon name="link" /><a href={d.url} target="_blank" rel="noopener noreferrer">SEC EDGAR</a></span>
              <span><Icon name="check" />Graded against the hand-built answer key</span>
            </div>
          </div>
          <Segmented label="Model" value={model} onChange={setModel} options={MODELS.map((m) => ({ value: m.id, label: m.name }))} />
        </div>
        <div className="kpis">
          <div className="kpi"><div className="k">Graded accuracy</div><div className="v">{pct(score, 1)}<small>{partials ? `${partials} partially right` : 'all correct'}</small></div></div>
          <div className="kpi"><div className="k"><i className="sw" style={{ background: 'var(--ok)' }} />Auto-accepted</div><div className="v">{auto}<small>of {FIELDS.length}, all correct</small></div></div>
          <div className="kpi"><div className="k">Quotes verified</div><div className="v">{found.filter((x) => x.check === 'verified').length}/{found.length}</div></div>
          <div className="kpi"><div className="k">Cost</div><div className="v">{usd(run.cost)}</div></div>
          <div className="kpi"><div className="k">Model time</div><div className="v">{Math.round(run.seconds)} s</div></div>
        </div>
        <div className="sheet-tools">
          <Segmented label="Filter" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All', n: FIELDS.length }, { value: 'partial', label: 'Partially right', n: partials }]} />
          <span className="muted hide-sm" style={{ fontSize: 12.5 }}>Recorded run of {MODEL[model]?.name} · <span className="kbd">J</span> <span className="kbd">K</span> move</span>
        </div>
        <div className="split">
          <TearSheet answers={run.answers} statusOf={statusOf} valueOf={valueOf} selected={sel} onSelect={(f) => { setSel(f); if (narrow) setDrawer(true); }} filter={filter} verdictOf={verdictOf} scrollKey={scrollKey} />
          {!narrow ? inspector : null}
        </div>
        {narrow && drawer ? <><div className="drawer-scrim" onClick={() => setDrawer(false)} /><div className="drawer-wrap">{inspector}</div></> : null}
      </div>
    </>
  );
}
