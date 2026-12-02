import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { ago, fmtDate } from '../lib/format.js';
import { startFromUpload } from '../lib/jobs.js';
import { Link, navigate } from '../lib/router.js';
import { MODEL, MODELS } from '../lib/schema.js';
import { list, subscribe } from '../lib/store.js';
import { Icon } from '../ui/icons.jsx';
import { Badge, useTitle } from '../ui/kit.jsx';

const EXAMPLES = ['Ranpak', 'Sinclair', 'Artivion', 'Carvana'];

export function ModelSelect({ model, setModel, className = 'select' }) {
  return (
    <select className={className} value={model} onChange={(e) => setModel(e.target.value)} aria-label="Model">
      {MODELS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
    </select>
  );
}

export function StatusSummary({ s }) {
  if (s.status === 'failed') return <Badge tone="bad" icon="alert">Failed</Badge>;
  if (s.status === 'reading' || s.status === 'extracting') return <Badge tone="info"><span className="spinner" />Running</Badge>;
  if (s.status === 'needs-confirm') return <Badge tone="warn" icon="alert">Check document</Badge>;
  if (s.status === 'stopped') return <Badge>Stopped</Badge>;
  const c = s.counts || {};
  return (
    <span className="status-cell">
      <Badge tone="ok" icon="checkCircle">{c.auto + c.approved + c.edited} accepted</Badge>
      {c.open ? <Badge tone="warn" icon="review">{c.open} to review</Badge> : <Badge tone="ok" icon="shield">Reviewed</Badge>}
    </span>
  );
}

export function AnalysesTable({ items, compact }) {
  return (
    <div className="card scroll-x">
      <table className="table">
        <thead><tr><th>Company</th><th className="hide-sm">Document</th>{compact ? null : <th className="hide-sm">Source</th>}<th className="hide-sm">Model</th><th>Status</th><th className="r">Updated</th></tr></thead>
        <tbody>
          {items.map((s) => (
            <tr key={s.id} className="click" onClick={() => navigate(`/analysis/${s.id}`)}>
              <td><Link to={`/analysis/${s.id}`} onClick={(e) => e.stopPropagation()}><b style={{ fontWeight: 500 }}>{s.title || s.company}</b></Link></td>
              <td className="hide-sm">{s.document}{s.dated ? <span className="muted"> · {fmtDate(s.dated)}</span> : null}</td>
              {compact ? null : <td className="hide-sm">{s.source === 'edgar' ? <Badge tone="outline" icon="bank">SEC EDGAR</Badge> : <Badge tone="outline" icon="upload">Upload</Badge>}</td>}
              <td className="hide-sm muted">{MODEL[s.model]?.name || s.model}</td>
              <td><StatusSummary s={s} /></td>
              <td className="r muted num">{ago(s.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Home({ status, model, setModel }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState({ items: [], loading: false, error: null, q: '' });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [over, setOver] = useState(false);
  const [recent, setRecent] = useState([]);
  const [busy, setBusy] = useState('');
  const fileRef = useRef(null);
  const inputRef = useRef(null);
  useTitle('New analysis');

  useEffect(() => {
    const refresh = () => list().then((xs) => setRecent(xs.slice(0, 8)));
    refresh();
    return subscribe(refresh);
  }, []);
  useEffect(() => {
    const text = q.trim();
    if (text.length < 2) { setRes({ items: [], loading: false, error: null, q: text }); return undefined; }
    const ctrl = new AbortController();
    setRes((r) => ({ ...r, loading: true }));
    const t = setTimeout(() => {
      api.companies(text, ctrl.signal)
        .then((j) => { setRes({ items: j.results, loading: false, error: null, q: text }); setActive(0); })
        .catch((e) => { if (e.name !== 'AbortError') setRes({ items: [], loading: false, error: e.message, q: text }); });
    }, 200);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q]);

  const choose = (c) => navigate(`/company/${c.cik}?name=${encodeURIComponent(c.name)}`);
  const example = async (name) => {
    setBusy(name);
    try {
      const j = await api.companies(name);
      if (j.results[0]) choose(j.results[0]);
    } catch (e) { setRes({ items: [], loading: false, error: e.message, q: name }); setOpen(true); }
    setBusy('');
  };
  const upload = (file) => {
    if (!file) return;
    const id = startFromUpload(file, model);
    navigate(`/analysis/${id}`);
  };
  const onKey = (e) => {
    if (!res.items.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(res.items.length - 1, i + 1)); setOpen(true); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    if (e.key === 'Enter') { e.preventDefault(); choose(res.items[active]); }
    if (e.key === 'Escape') setOpen(false);
  };
  const live = status && !status.offline;

  return (
    <>
      <div className="topbar"><div className="crumbs"><b>New analysis</b></div></div>
      <div className="page">
        <div className="hero">
          <h1>Draft a tear sheet from any credit agreement</h1>
          <p>Name a public company and the agent finds its latest credit agreement on SEC EDGAR, or upload one from a data room. Every field comes back with the section and the exact clause it came from, checked against the agreement.</p>
          {status && !status.offline && !status.extraction ? <div className="alert warn" style={{ marginBottom: 14 }}><Icon name="alert" /><div>Live extraction is not configured on this deployment, so new analyses can’t run. The evaluation results still work.</div></div> : null}
          {status?.offline ? <div className="alert bad" style={{ marginBottom: 14 }}><Icon name="alert" /><div>The app’s server is unreachable, so EDGAR search and extraction are unavailable right now.</div></div> : null}
          <div className="search" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
            <div className="search-box">
              <Icon name="search" />
              <input ref={inputRef} value={q} placeholder="Company name or ticker, e.g. Ranpak or SBGI" autoFocus disabled={!live || !status.edgar}
                onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={onKey}
                role="combobox" aria-expanded={open && q.trim().length >= 2} aria-controls="company-results" aria-label="Company name or ticker" />
              {res.loading ? <span className="spinner" style={{ color: 'var(--text-3)' }} /> : null}
              <ModelSelect model={model} setModel={setModel} />
            </div>
            {open && q.trim().length >= 2 ? (
              <div className="results" id="company-results" role="listbox">
                {res.error ? <div className="hint">{res.error}</div> : null}
                {!res.error && !res.loading && res.q === q.trim() && !res.items.length ? <div className="hint">No company on EDGAR matches “{q.trim()}”. Private companies don’t file with the SEC; upload their agreement instead.</div> : null}
                {res.items.map((c, i) => (
                  <button key={c.cik} type="button" role="option" aria-selected={i === active} onMouseEnter={() => setActive(i)} onClick={() => choose(c)}>
                    <Icon name="building" size={16} />
                    <span>{c.name}</span>
                    {c.tickers.slice(0, 2).map((t) => <span key={t} className="ticker">{t}</span>)}
                    <span className="cik">CIK {c.cik.replace(/^0+/, '')}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <div className="examples">
            Try
            {EXAMPLES.map((n) => <button key={n} type="button" disabled={!live || Boolean(busy)} onClick={() => example(n)}>{busy === n ? 'Looking up…' : n}</button>)}
          </div>
          <div className="or">or</div>
          <label className={`drop ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); upload(e.dataTransfer.files?.[0]); }}>
            <Icon name="upload" />
            <div><b>Upload a credit agreement</b><span>PDF, HTML or text, up to 40 MB. The file is read in your browser; only the excerpts for each field group go to the model.</span></div>
            <input ref={fileRef} type="file" accept=".pdf,.htm,.html,.txt,application/pdf,text/html,text/plain" onChange={(e) => upload(e.target.files?.[0])} />
          </label>
        </div>

        <div className="how">
          <div><b><span>1</span>Find</b><p>Searches the company’s SEC filings, reads each exhibit’s title page, and picks the latest full credit agreement. Later amendments are flagged.</p></div>
          <div><b><span>2</span>Read</b><p>Parses numbered sections and defined terms, then builds one focused excerpt pack per field group instead of sending 250 pages.</p></div>
          <div><b><span>3</span>Extract</b><p>The model fills 28 tear-sheet fields. Each answer carries a section citation and a verbatim quote, or says the term is absent.</p></div>
          <div><b><span>4</span>Verify</b><p>Code checks every quote against the agreement. Only verified, high-confidence answers skip review; everything else goes to a person.</p></div>
        </div>

        <h2 className="section-title">Recent analyses {recent.length ? <Link to="/analyses" className="muted" style={{ marginLeft: 'auto', fontSize: 13 }}>View all</Link> : null}</h2>
        {recent.length ? <AnalysesTable items={recent} /> : (
          <div className="card"><div className="empty"><Icon name="list" /><b>No analyses yet</b><div>They’re saved in this browser as you run them. To see finished, graded tear sheets first, open <Link to="/evals/sinclair_2025?model=anthropic">Sinclair</Link>, <Link to="/evals/ranpak_2024?model=anthropic">Ranpak</Link> or <Link to="/evals/artivion_2024?model=anthropic">Artivion</Link> from the evaluation set.</div></div></div>
        )}
      </div>
    </>
  );
}
