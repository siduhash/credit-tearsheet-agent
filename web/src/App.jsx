import { useEffect, useState } from 'react';
import { api } from './lib/api.js';
import { Link, match, useRoute } from './lib/router.js';
import { DEFAULT_MODEL, MODEL } from './lib/schema.js';
import { list, subscribe } from './lib/store.js';
import { Icon, Logo } from './ui/icons.jsx';
import { ToastProvider } from './ui/kit.jsx';
import { Analyses } from './views/Analyses.jsx';
import { Analysis } from './views/Analysis.jsx';
import { Company } from './views/Company.jsx';
import { EvalSheet } from './views/EvalSheet.jsx';
import { Evals } from './views/Evals.jsx';
import { Fields } from './views/Fields.jsx';
import { Home } from './views/Home.jsx';
import { Review } from './views/Review.jsx';

const NAV = [
  { to: '/', label: 'New analysis', icon: 'plus', active: (p) => p === '/' || p.startsWith('/company') },
  { to: '/analyses', label: 'Analyses', icon: 'list', active: (p) => p.startsWith('/analys') },
  { to: '/review', label: 'Review queue', icon: 'inbox', active: (p) => p.startsWith('/review'), count: 'open' },
  { to: '/evals', label: 'Evaluations', icon: 'chart', active: (p) => p.startsWith('/evals') },
  { to: '/fields', label: 'Field schema', icon: 'layers', active: (p) => p.startsWith('/fields') },
];

function useModel() {
  const [model, setModelState] = useState(() => {
    try { const m = localStorage.getItem('tsa:model'); return MODEL[m] ? m : DEFAULT_MODEL; } catch { return DEFAULT_MODEL; }
  });
  const setModel = (m) => { setModelState(m); try { localStorage.setItem('tsa:model', m); } catch { /* ignore */ } };
  return [model, setModel];
}

export default function App() {
  const { path, query } = useRoute();
  const [status, setStatus] = useState(null);
  const [open, setOpen] = useState(0);
  const [drawer, setDrawer] = useState(false);
  const [model, setModel] = useModel();
  useEffect(() => { api.status().then(setStatus).catch(() => setStatus({ offline: true, edgar: false, extraction: false })); }, []);
  useEffect(() => {
    const refresh = () => list().then((xs) => setOpen(xs.reduce((s, x) => s + (x.status === 'done' ? x.counts?.open || 0 : 0), 0)));
    refresh();
    return subscribe(refresh);
  }, []);
  useEffect(() => { setDrawer(false); }, [path]);

  let view;
  let m;
  if (path === '/') view = <Home status={status} model={model} setModel={setModel} />;
  else if ((m = match('/company/:cik', path))) view = <Company cik={m.cik} name={query.name} status={status} model={model} setModel={setModel} />;
  else if ((m = match('/analysis/:id', path))) view = <Analysis id={m.id} status={status} focus={query.field} />;
  else if (path === '/analyses') view = <Analyses />;
  else if (path === '/review') view = <Review />;
  else if (path === '/evals') view = <Evals />;
  else if ((m = match('/evals/:slug', path))) view = <EvalSheet slug={m.slug} model={query.model} focus={query.field} />;
  else if (path === '/fields') view = <Fields />;
  else view = <div className="page"><div className="empty"><Icon name="file" /><b>Page not found</b><Link to="/">Start a new analysis</Link></div></div>;

  const health = status?.offline
    ? [['bad', 'API offline']]
    : status ? [[status.edgar ? 'ok' : 'warn', status.edgar ? 'SEC EDGAR connected' : 'EDGAR not configured'], [status.extraction ? 'ok' : 'warn', status.extraction ? `Extraction: ${MODEL[model]?.name || model}` : 'Extraction not configured']] : [['', 'Checking services…']];

  return (
    <ToastProvider>
      <div className="mobilebar">
        <button type="button" className="icon-btn" aria-label="Open menu" onClick={() => setDrawer(true)}><Icon name="menu" /></button>
        <Link to="/" className="brand" style={{ padding: 0 }}><Logo />Tearsheet Agent</Link>
      </div>
      <div className="app">
        {drawer ? <div className="scrim" onClick={() => setDrawer(false)} /> : null}
        <nav className={`side ${drawer ? 'open' : ''}`} aria-label="Main">
          <Link to="/" className="brand"><Logo /><span>Tearsheet Agent<small>Credit agreement analysis</small></span></Link>
          <div className="nav">
            {NAV.map((n) => (
              <Link key={n.to} to={n.to} aria-current={n.active(path) ? 'page' : undefined}>
                <Icon name={n.icon} />{n.label}{n.count === 'open' && open ? <span className="count">{open}</span> : null}
              </Link>
            ))}
          </div>
          <div className="side-foot">
            <div className="health">{health.map(([tone, label]) => <span key={label}><i className={`dot ${tone}`} />{label}</span>)}</div>
            <span>Built by Siddhant Urunkar · <a href="https://github.com/siduhash/credit-tearsheet-agent" target="_blank" rel="noopener noreferrer">Source on GitHub</a></span>
          </div>
        </nav>
        <main className="main">{view}</main>
      </div>
    </ToastProvider>
  );
}
