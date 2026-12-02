import { Fragment, useEffect, useMemo, useState } from 'react';
import { fmtDate, pct, usd } from '../lib/format.js';
import { Link } from '../lib/router.js';
import { DEFAULT_MODEL } from '../lib/schema.js';
import { Icon } from '../ui/icons.jsx';
import { Badge, useTitle } from '../ui/kit.jsx';

export function useEvalSummary() {
  const [s, setS] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => { fetch('/eval/summary.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(setS).catch(setErr); }, []);
  return [s, err];
}

const short = (company) => company.replace(/,? (Inc\.|Corp\.|Corporation|Group, Inc\.)$/, '').replace(/ Television Group, Inc\.$/, '').split(' ')[0].replace(/,$/, '');

function Bars({ rows, fmt, max }) {
  const top = max ?? Math.max(...rows.map((r) => r.v));
  return (
    <div className="bars">
      {rows.map((r) => (
        <div className="barrow" key={r.label}>
          <span>{r.label}</span>
          <span className="track"><i style={{ width: `${Math.max(2, (100 * r.v) / top)}%`, background: r.color || 'var(--brand)' }} /></span>
          <span className="val">{fmt(r.v)}</span>
        </div>
      ))}
    </div>
  );
}

export function Evals() {
  const [s, err] = useEvalSummary();
  useTitle('Evaluations');
  const order = useMemo(() => (s ? [...s.models].sort((a, b) => (a.id === DEFAULT_MODEL ? -1 : b.id === DEFAULT_MODEL ? 1 : 0)) : []), [s]);
  if (err) return <div className="page"><div className="empty"><Icon name="alert" /><b>Couldn’t load the evaluation</b></div></div>;
  if (!s) return <div className="page"><div className="empty"><span className="spinner" /></div></div>;
  const byId = Object.fromEntries(s.models.map((m) => [m.id, m]));
  const def = byId[DEFAULT_MODEL];
  const cell = Object.fromEntries(s.grid.map((g) => [`${g.slug}|${g.fid}|${g.model}`, g]));
  const partialGroups = Object.values(s.partials.reduce((acc, p) => {
    const k = `${p.slug}|${p.fid}`;
    (acc[k] ||= { ...p, models: [] }).models.push(p.model);
    return acc;
  }, {}));

  return (
    <>
      <div className="topbar"><div className="crumbs"><b>Evaluations</b></div></div>
      <div className="page">
        <div className="a-head">
          <div>
            <h1 className="title">How accurate is the agent?</h1>
            <p className="sub">Three public credit agreements, 28 fields each, run through three models and graded blind against an answer key built by hand.</p>
          </div>
          <div className="status-cell" style={{ alignSelf: 'center' }}>
            <Badge tone="outline" icon="file">{s.agreements.length} agreements</Badge>
            <Badge tone="outline" icon="layers">{s.fields.length} fields</Badge>
            <Badge tone="outline" icon="cpu">{s.models.length} models</Badge>
            <Badge tone="outline" icon="check">{s.answers} graded answers</Badge>
          </div>
        </div>

        <div className="alert info" style={{ marginTop: 18 }}>
          <Icon name="sparkle" />
          <div><b>Finding.</b> Once retrieval was fixed, all three models scored 98–99% with no invented and no missed values, and every auto-accepted answer was correct. They differ in how much they let through without review, in cost and in speed. {def.name} is the default: joint-best accuracy, {pct(def.autoShare)} auto-accepted, {usd(def.costPerAgreement)} and about {Math.round(def.secondsPerAgreement)} s of model time per agreement.</div>
        </div>

        <h2 className="section-title">Models</h2>
        <div className="models3">
          {order.map((m) => (
            <div key={m.id} className={`mcard ${m.id === DEFAULT_MODEL ? 'best' : ''}`}>
              <div className="h"><div><b>{m.name}</b><small>{m.provider} · {m.modelId}</small></div>{m.id === DEFAULT_MODEL ? <Badge tone="info">Default</Badge> : null}</div>
              <div className="mstats">
                <div><span>Accuracy, 25 core fields</span><b>{pct(m.accuracyCore, 1)}</b></div>
                <div><span>Exactly right (strict)</span><b>{pct(m.accuracyStrict, 1)}</b></div>
                <div><span>Auto-accepted</span><b>{pct(m.autoShare)}<small>{m.autoAccepted} of {m.answers}</small></b></div>
                <div><span>Errors among auto-accepted</span><b>{m.autoErrors}</b></div>
                <div><span>Invented / missed values</span><b>{m.invented} / {m.missed}</b></div>
                <div><span>Partially right</span><b>{m.partials}</b></div>
                <div><span>Cost per agreement</span><b>{usd(m.costPerAgreement)}</b></div>
                <div><span>Model time per agreement</span><b>{Math.round(m.secondsPerAgreement)} s</b></div>
              </div>
            </div>
          ))}
        </div>

        <div className="two" style={{ marginTop: 16 }}>
          <div className="card">
            <div className="card-h"><h3>Let through without review</h3><span className="muted" style={{ marginLeft: 'auto', fontSize: 12.5 }}>share of answers auto-accepted</span></div>
            <div className="card-b"><Bars rows={order.map((m) => ({ label: m.name, v: m.autoShare, color: 'var(--ok)' }))} fmt={(v) => pct(v)} max={1} /><p className="muted" style={{ margin: '12px 0 0', fontSize: 12.5 }}>Auto-accept requires a verbatim quote in the cited section and high model confidence. None of the {s.models.reduce((t, m) => t + m.autoAccepted, 0)} auto-accepted answers was graded wrong or partial.</p></div>
          </div>
          <div className="card">
            <div className="card-h"><h3>Cost per agreement</h3><span className="muted" style={{ marginLeft: 'auto', fontSize: 12.5 }}>OpenRouter, USD</span></div>
            <div className="card-b"><Bars rows={order.map((m) => ({ label: m.name, v: m.costPerAgreement }))} fmt={(v) => usd(v)} /><p className="muted" style={{ margin: '12px 0 0', fontSize: 12.5 }}>Seven calls per agreement, one per field group. Model time per agreement: {order.map((m) => `${m.name} ${Math.round(m.secondsPerAgreement)} s`).join(', ')} (calls run in parallel in the app).</p></div>
          </div>
        </div>

        <h2 className="section-title">Retrieval mattered more than the model</h2>
        <div className="two" style={{ alignItems: 'start' }}>
          <div className="card">
            <div className="card-h"><h3>Values marked “not found” that were in the agreement</h3></div>
            <div className="card-b">
              <div className="cmp">
                <span className="h" /> <span className="h">First run</span><span className="h">After the retrieval fix</span>
                {order.map((m) => (
                  <Fragment key={m.id}><span>{m.name}</span><b className="num" style={{ color: 'var(--bad)' }}>{s.run1[m.id]?.notFoundButInKey ?? '–'}</b><b className="num" style={{ color: 'var(--ok)' }}>{m.missed}</b></Fragment>
                ))}
              </div>
            </div>
          </div>
          <div className="prose" style={{ fontSize: 13.5 }}>
            <p>In the first run, most misses came from excerpts that never reached the model: a definition the field depends on, or the covenant section where a defined term does its work. Fixing what each field group is sent (matching defined terms by their words, and adding the passages where key terms are used) removed every miss for every model.</p>
            <p>Published work points the same way. Long-context models use information unevenly depending on where it sits in the input (Liu et al., 2023). On FinanceBench, GPT-4-Turbo with shared-store retrieval failed or refused 81% of 150 sampled questions and did far better when given the right pages (Islam et al., 2023).</p>
          </div>
        </div>

        <h2 className="section-title">Field by field <span className="muted">each cell is one graded answer</span></h2>
        <div className="card">
          <div className="card-b">
            <div className="legend" style={{ marginBottom: 12 }}>
              <span><i className="sw" style={{ background: 'var(--ok-soft)', outline: '1px solid var(--ok)' }} />Correct</span>
              <span><i className="sw" style={{ background: 'var(--warn-soft)', outline: '1px solid var(--warn)' }} />Partially right</span>
              <span><i className="sw" style={{ background: 'var(--ok)', height: 3, width: 12 }} />Auto-accepted (underline)</span>
              <span className="muted">Columns: C = {byId.anthropic?.name}, O = {byId.openai?.name}, G = {byId.google?.name}</span>
            </div>
            <div className="grid-wrap">
              <table className="vgrid">
                <thead>
                  <tr><th className="l" />{s.agreements.map((ag) => <th key={ag.slug} colSpan={3}>{short(ag.company)}</th>)}</tr>
                  <tr><th className="l">Field</th>{s.agreements.flatMap((ag) => ['anthropic', 'openai', 'google'].map((mm) => <th key={ag.slug + mm}>{mm === 'anthropic' ? 'C' : mm === 'openai' ? 'O' : 'G'}</th>))}</tr>
                </thead>
                <tbody>
                  {s.fields.map((f) => (
                    <tr key={f.id}>
                      <td className="l"><span className="mono muted">{f.id}</span> {f.label}</td>
                      {s.agreements.flatMap((ag) => ['anthropic', 'openai', 'google'].map((mm) => {
                        const g = cell[`${ag.slug}|${f.id}|${mm}`];
                        const v = (g?.verdict || '').toLowerCase();
                        return (
                          <td key={ag.slug + mm} className={`c ${v} ${g?.route === 'auto' ? 'auto' : ''}`} title={`${short(ag.company)} · ${f.label} · ${byId[mm]?.name}: ${g?.verdict || 'not graded'}${g?.route === 'auto' ? ', auto-accepted' : ', sent to review'}`}>
                            <Link to={`/evals/${ag.slug}?model=${mm}&field=${f.id}`} style={{ color: 'inherit', textDecoration: 'none', display: 'block' }}>{v === 'correct' ? '✓' : v === 'partial' ? '½' : v === 'wrong' ? '✗' : '·'}</Link>
                          </td>
                        );
                      }))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <h2 className="section-title">Where answers fell short <span className="muted">{s.partials.length} partially right, none wrong</span></h2>
        <div className="card">
          {partialGroups.map((p) => (
            <div className="pcard" key={`${p.slug}${p.fid}`}>
              <div className="h">
                <b>{p.field}</b><span className="mono muted">{p.fid}</span><span className="muted">·</span><span>{p.company}</span>
                {p.models.map((mm) => <Badge key={mm} tone="warn">{byId[mm]?.name}</Badge>)}
                <Link to={`/evals/${p.slug}?model=${p.models[0]}&field=${p.fid}`} style={{ marginLeft: 'auto', fontSize: 13 }}>Open in tear sheet</Link>
              </div>
              <div className="vs">
                <div><small>Answer key{p.keySection ? ` · ${p.keySection}` : ''}</small>{p.keyValue}</div>
                <div><small>Model answer{p.found ? ` · ${p.section}` : ''} · {p.route === 'auto' ? 'auto-accepted' : 'sent to review'}</small>{p.found ? p.value : <><i>Marked not in agreement.</i>{p.modelNote ? ` Model note: ${p.modelNote}` : ''}</>}</div>
              </div>
              {p.note ? <div className="muted" style={{ fontSize: 13 }}>Grader: {p.note}</div> : null}
            </div>
          ))}
        </div>

        <h2 className="section-title">Evaluated tear sheets</h2>
        <div className="card scroll-x">
          <table className="table">
            <thead><tr><th>Agreement</th><th className="hide-sm">Structure</th>{order.map((m) => <th key={m.id}>{m.name}</th>)}</tr></thead>
            <tbody>
              {s.agreements.map((ag) => (
                <tr key={ag.slug}>
                  <td><b style={{ fontWeight: 500 }}>{ag.company}</b><div className="muted">{ag.document}, {fmtDate(ag.dated)}</div></td>
                  <td className="hide-sm muted" style={{ maxWidth: 320 }}>{ag.structure}</td>
                  {order.map((m) => {
                    const mine = s.grid.filter((g) => g.slug === ag.slug && g.model === m.id);
                    const score = mine.reduce((t, g) => t + (g.verdict === 'Correct' ? 1 : g.verdict === 'Partial' ? 0.5 : 0), 0) / mine.length;
                    return <td key={m.id}><Link to={`/evals/${ag.slug}?model=${m.id}`}>{pct(score, 1)}</Link><div className="muted">{mine.filter((g) => g.route === 'auto').length} auto-accepted</div></td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h2 className="section-title">Method</h2>
        <div className="two" style={{ alignItems: 'start' }}>
          <div className="prose">
            <p><b>Answer key.</b> Siddhant Urunkar filled the 28 fields for each agreement by hand, without AI, before any model ran.</p>
            <p><b>Blind grading.</b> The {s.answers} answers were shuffled within each field and labelled Answer 1, 2 and 3; identical answers were merged, leaving {s.rows} rows. {s.byRule} rows were scored by rule (absences, numbers, names). For the rest, an AI drafted verdicts and notes and Siddhant reviewed and confirmed every one before the model names were revealed.</p>
            <p><b>Verdicts.</b> Correct = matches the agreement. Partially right = right but incomplete, for example a missing step-down; scored as half. Wrong = incorrect, missed or invented. Accuracy is reported on the 25 core fields; the three liability-management fields are a stretch set.</p>
            <p><b>Same setup for every model:</b> the same prompt, the same excerpt packs, strict JSON output, medium reasoning effort, through one API.</p>
          </div>
          <div className="prose">
            <p><b>Limits.</b></p>
            <ul>
              <li>Three agreements is a small sample. The results show the method works; they don’t pin down each model’s accuracy to a decimal.</li>
              <li>Retrieval was tuned on these same three agreements after the first run, so expect lower accuracy on new documents until a held-out set is graded.</li>
              <li>One run per model, so run-to-run variation isn’t measured.</li>
              <li>AI-assisted grading can share blind spots with the models graded; every verdict was checked by a person to limit this.</li>
              <li>Prices are OpenRouter list prices on Dec 1, 2026.</li>
            </ul>
            <p><b>Further reading.</b> <a href="https://arxiv.org/abs/2311.11944" target="_blank" rel="noopener noreferrer">FinanceBench</a> (Islam et al., 2023); <a href="https://arxiv.org/abs/2307.03172" target="_blank" rel="noopener noreferrer">Lost in the Middle</a> (Liu et al., 2023); <a href="https://www.hbs.edu/faculty/Pages/item.aspx?num=64700" target="_blank" rel="noopener noreferrer">Navigating the Jagged Technological Frontier</a> (Dell’Acqua et al., 2023).</p>
          </div>
        </div>
      </div>
    </>
  );
}
