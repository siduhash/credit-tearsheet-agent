import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { fmtDate, plural, prettyName } from '../lib/format.js';
import { startFromEdgar } from '../lib/jobs.js';
import { Link, navigate } from '../lib/router.js';
import { MODEL } from '../lib/schema.js';
import { findExisting } from '../lib/store.js';
import { Icon } from '../ui/icons.jsx';
import { Badge, Button, useTitle } from '../ui/kit.jsx';
import { ModelSelect } from './Home.jsx';

const KIND = {
  agreement: ['ok', 'Credit agreement'],
  amendment: ['warn', 'Amendment'],
  receivables: ['', 'Receivables facility'],
  other: ['', 'Other exhibit'],
  unreadable: ['bad', 'Unreadable'],
};

function Step({ state, title, children }) {
  return (
    <div className={`step ${state}`}>
      <span className="ic">{state === 'run' ? <span className="spinner" /> : <Icon name={state === 'fail' ? 'x' : 'check'} />}</span>
      <div><b>{title}</b>{children ? <p>{children}</p> : null}</div>
    </div>
  );
}

export function Company({ cik, name, status, model, setModel }) {
  const [r, setR] = useState(null);
  const [error, setError] = useState(null);
  const [existing, setExisting] = useState(null);
  const [tick, setTick] = useState(0);
  useTitle(name || 'Company');
  useEffect(() => {
    let live = true;
    setR(null); setError(null);
    const t = setInterval(() => setTick((x) => x + 1), 900);
    api.agreements(cik).then((x) => { if (live) setR(x); }).catch((e) => { if (live) setError(e); }).finally(() => clearInterval(t));
    return () => { live = false; clearInterval(t); };
  }, [cik]);
  const pick = r?.candidates.find((c) => c.id === r.pickId) || null;
  const later = r ? r.candidates.filter((c) => r.laterAmendmentIds.includes(c.id)) : [];
  useEffect(() => { if (pick) findExisting(pick.url, model).then(setExisting); }, [pick?.url, model]);
  const title = prettyName(r?.entity?.name || name) || `CIK ${cik}`;
  const canRun = status?.extraction;

  const analyze = (candidate) => {
    const id = startFromEdgar({ entity: r.entity.name ? r.entity : { cik, name: title }, candidate, search: r.search, candidates: r.candidates, laterAmendments: candidate.id === r.pickId ? later : [], model });
    navigate(`/analysis/${id}`);
  };
  const searching = !r && !error;

  return (
    <>
      <div className="topbar">
        <div className="crumbs"><Link to="/">New analysis</Link><Icon name="chevronRight" size={14} /><b>{title}</b></div>
      </div>
      <div className="page">
        <div className="a-head">
          <div>
            <h1 className="title">{title}</h1>
            <p className="sub">Finding the latest credit agreement on SEC EDGAR · CIK {String(cik).replace(/^0+/, '')}</p>
          </div>
        </div>

        <div className="two" style={{ marginTop: 20, alignItems: 'start' }}>
          <div className="card">
            <div className="card-h"><Icon name="sparkle" size={16} /><h2>Agent steps</h2>{r ? <span className="muted" style={{ marginLeft: 'auto', fontSize: 12.5 }}>{(r.ms / 1000).toFixed(1)} s</span> : null}</div>
            <div className="card-b trace">
              <Step state={searching && tick < 2 ? 'run' : error ? 'fail' : 'done'} title="Search the company’s filings">
                {r ? `${plural(r.search.filingsMatched, 'filing')} since ${fmtDate(r.search.from)} mention a credit, loan or financing agreement.` : error ? error.message : 'Full-text search of EDGAR for credit-agreement language.'}
              </Step>
              {(searching && tick >= 2) || r ? (
                <Step state={r ? 'done' : 'run'} title="Keep the material contracts">
                  {r ? `${plural(r.search.exhibits, 'EX-10 exhibit')}; reading the title page of the newest ${r.search.read}.` : 'Filtering to EX-10 exhibits, newest first.'}
                </Step>
              ) : null}
              {(searching && tick >= 4) || r ? (
                <Step state={r ? 'done' : 'run'} title="Read each title page">
                  {r ? `${r.candidates.filter((c) => c.kind === 'agreement').length} full agreements, ${r.candidates.filter((c) => c.kind === 'amendment').length} amendments, ${r.candidates.filter((c) => !['agreement', 'amendment'].includes(c.kind)).length} other.` : 'Classifying full agreements, amendments and other exhibits.'}
                </Step>
              ) : null}
              {r ? (
                <Step state={pick ? 'done' : 'fail'} title={pick ? 'Pick the latest full agreement' : 'No full credit agreement found'}>
                  {pick ? `${pick.title}${pick.dated ? `, dated ${pick.dated}` : ''} (${pick.exhibit} to a ${pick.form} filed ${fmtDate(pick.filed)}).` : r.search.exhibits ? 'None of the newest exhibits is a full credit agreement.' : 'No credit agreement has been filed as an exhibit.'}
                </Step>
              ) : null}
              {r && pick ? (
                <Step state="done" title={later.length ? `${plural(later.length, 'later amendment')} found` : 'No later amendments found'}>
                  {later.length ? 'They change the agreement’s terms and are not applied to the tear sheet. Each is linked below.' : 'No amendment filed since this agreement among the exhibits read.'}
                </Step>
              ) : null}
            </div>
          </div>

          <div className="card">
            <div className="card-h"><Icon name="file" size={16} /><h2>Selected document</h2></div>
            <div className="card-b">
              {searching ? <div className="trace"><div className="shimmer" style={{ width: '70%', marginBottom: 10 }} /><div className="shimmer" style={{ width: '45%' }} /></div> : null}
              {error ? <div className="alert bad"><Icon name="alert" /><div className="grow">{error.message}<div style={{ marginTop: 8 }}><Button size="sm" onClick={() => navigate(`/company/${cik}?name=${encodeURIComponent(name || '')}`, { replace: true })}>Try again</Button></div></div></div> : null}
              {r && !pick ? (
                <div className="prose" style={{ fontSize: 13.5 }}>
                  {r.search.exhibits ? <p>None of the newest {r.search.read} material-contract exhibits is a full credit agreement. If one of the exhibits below is the document you want, analyze it directly.</p>
                    : <p>{title}’s filings since {fmtDate(r.search.from)} mention credit agreements, but none was filed as an exhibit. Large investment-grade companies often file only a summary, and private borrowers don’t file at all.</p>}
                  <p style={{ margin: 0 }}>If you have the agreement, <Link to="/">upload it</Link> and the same pipeline runs on the file.</p>
                </div>
              ) : null}
              {pick ? (
                <div style={{ display: 'grid', gap: 14 }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 16 }}>{pick.title}</div>
                    <div className="meta-row">
                      {pick.dated ? <span><Icon name="calendar" />Dated {pick.dated}</span> : null}
                      {pick.agent ? <span><Icon name="bank" />{pick.agent}, agent</span> : null}
                      <span><Icon name="file" />{pick.exhibit} · {pick.form} filed {fmtDate(pick.filed)}</span>
                    </div>
                  </div>
                  {later.length ? (
                    <div className="alert warn"><Icon name="alert" /><div>{plural(later.length, 'amendment')} filed later: {later.map((x, i) => <span key={x.id}>{i ? '; ' : ''}<a href={x.url} target="_blank" rel="noopener noreferrer">{x.title || 'Amendment'}</a> ({fmtDate(x.filed)})</span>)}. The tear sheet reflects the agreement as signed.</div></div>
                  ) : null}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                    {existing ? (
                      <>
                        <Button variant="primary" icon="file" onClick={() => navigate(`/analysis/${existing.id}`)}>Open your analysis from {fmtDate(existing.updatedAt.slice(0, 10))}</Button>
                        <Button icon="refresh" disabled={!canRun} onClick={() => analyze(pick)}>Run again</Button>
                      </>
                    ) : (
                      <Button variant="primary" size="lg" icon="play" disabled={!canRun} onClick={() => analyze(pick)}>Analyze this agreement</Button>
                    )}
                    <ModelSelect model={model} setModel={setModel} />
                    <a href={pick.url} target="_blank" rel="noopener noreferrer" className="btn ghost">View on EDGAR <Icon name="ext" /></a>
                  </div>
                  {!canRun ? <p className="muted" style={{ margin: 0 }}>Extraction isn’t configured on this deployment.</p> : <p className="muted" style={{ margin: 0 }}>Seven model calls in parallel with {MODEL[model]?.name}; usually under a minute.</p>}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {r ? (
          <>
            <h2 className="section-title">Exhibits read <span className="muted">newest first</span></h2>
            <div className="card scroll-x">
              <table className="table">
                <thead><tr><th>Filed</th><th>Document</th><th className="hide-sm">Dated</th><th className="hide-sm">Filing</th><th>Type</th><th className="r" /></tr></thead>
                <tbody>
                  {r.candidates.map((c) => {
                    const [tone, label] = KIND[c.kind] || KIND.other;
                    return (
                      <tr key={c.id} className={c.id === r.pickId ? 'picked' : ''}>
                        <td className="num" style={{ whiteSpace: 'nowrap' }}>{fmtDate(c.filed)}</td>
                        <td><a href={c.url} target="_blank" rel="noopener noreferrer">{c.title || c.url.split('/').pop()}</a>{c.id === r.pickId ? <> <Badge tone="ok" icon="check">Selected</Badge></> : null}{r.laterAmendmentIds.includes(c.id) ? <> <Badge tone="warn">Amends selected</Badge></> : null}</td>
                        <td className="hide-sm">{c.dated || '–'}</td>
                        <td className="hide-sm mono">{c.form} {c.exhibit}</td>
                        <td><Badge tone={tone}>{label}</Badge></td>
                        <td className="r">{['agreement', 'amendment'].includes(c.kind) && c.id !== r.pickId ? <Button size="sm" disabled={!canRun} onClick={() => analyze(c)}>Analyze</Button> : null}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="muted" style={{ fontSize: 12.5 }}>EDGAR full-text search: {r.search.query} · filings from {fmtDate(r.search.from)} to {fmtDate(r.search.to)}.</p>
          </>
        ) : null}
      </div>
    </>
  );
}
