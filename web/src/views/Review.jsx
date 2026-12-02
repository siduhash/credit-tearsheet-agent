import { useEffect, useState } from 'react';
import { Link, navigate } from '../lib/router.js';
import { FIELD, FIELDS } from '../lib/schema.js';
import { fieldStatus, list, load, subscribe } from '../lib/store.js';
import { Icon } from '../ui/icons.jsx';
import { StatusBadge, useTitle } from '../ui/kit.jsx';

const WHY = {
  verified: (x) => `Quote verified; model confidence ${x.confidence}`,
  verified_other_section: () => 'Quote found outside the cited section',
  not_found: () => 'Quote not found in the agreement',
  too_short: () => 'Quote too short to check',
};

export function Review() {
  const [rows, setRows] = useState(null);
  useTitle('Review queue');
  useEffect(() => {
    const refresh = async () => {
      const out = [];
      for (const s of await list()) {
        if (s.status !== 'done' || !s.counts?.open) continue;
        const a = await load(s.id);
        if (!a) continue;
        for (const f of FIELDS) {
          const st = fieldStatus(a, f.id);
          if (!['review', 'absent', 'failed'].includes(st)) continue;
          const x = a.answers[f.id] || {};
          out.push({ id: a.id, title: a.title, fid: f.id, st, value: x.found ? x.value : '', why: st === 'absent' ? 'Model found no such term' : st === 'failed' ? 'Extraction failed' : (WHY[x.check] || WHY.not_found)(x) });
        }
      }
      setRows(out);
    };
    refresh();
    return subscribe(refresh);
  }, []);
  return (
    <>
      <div className="topbar"><div className="crumbs"><b>Review queue</b></div></div>
      <div className="page">
        <p className="sub" style={{ marginTop: 0, marginBottom: 16 }}>Every field across your analyses that a person still needs to check. Open one to see its clause and approve, edit or reject it.</p>
        {rows === null ? <div className="empty"><span className="spinner" /></div> : rows.length ? (
          <div className="card scroll-x">
            <table className="table">
              <thead><tr><th>Agreement</th><th>Field</th><th className="hide-sm">Value</th><th>Status</th><th className="hide-sm">Why</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.id}${r.fid}`} className="click" onClick={() => navigate(`/analysis/${r.id}?field=${r.fid}`)}>
                    <td>{r.title}</td>
                    <td><span className="mono muted">{r.fid}</span> {FIELD[r.fid].label}</td>
                    <td className="hide-sm" style={{ maxWidth: 420 }}>{r.value ? (r.value.length > 140 ? `${r.value.slice(0, 140)}…` : r.value) : <span className="muted">–</span>}</td>
                    <td><StatusBadge status={r.st} /></td>
                    <td className="hide-sm muted">{r.why}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="card"><div className="empty"><Icon name="inbox" /><b>Nothing to review</b><div>Fields that need a person show up here after an analysis runs. <Link to="/">Start one</Link>.</div></div></div>}
      </div>
    </>
  );
}
