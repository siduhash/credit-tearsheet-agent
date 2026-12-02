import { FIELDS, GROUPS, SCHEMA } from '../lib/schema.js';
import { Icon } from '../ui/icons.jsx';
import { Badge, useTitle } from '../ui/kit.jsx';

export function Fields() {
  useTitle('Field schema');
  return (
    <>
      <div className="topbar"><div className="crumbs"><b>Field schema</b></div><div className="actions"><Badge tone="outline">Schema v{SCHEMA.version}</Badge></div></div>
      <div className="page">
        <div className="two" style={{ alignItems: 'start', marginBottom: 18 }}>
          <div className="prose">
            <p>The tear sheet has <b>{FIELDS.length} fields in {GROUPS.length} groups</b>, from parties and pricing to the liability-management protections lenders now negotiate. Each group is extracted in one model call with its own excerpt pack, so the model reads the 5 to 40 pages that matter instead of the whole agreement.</p>
          </div>
          <div className="card">
            <div className="card-h"><Icon name="shield" size={16} /><h3>Routing rule</h3></div>
            <div className="card-b prose" style={{ fontSize: 13.5 }}>
              <p style={{ margin: 0 }}>A field is <b>auto-accepted</b> only when the model quotes the clause, the quote is found word for word in the section it cites, and the model reports high confidence. Everything else, including every “not in this agreement”, goes to a person.</p>
            </div>
          </div>
        </div>
        {GROUPS.map((g) => (
          <div key={g.id} className="card" style={{ marginBottom: 14 }}>
            <div className="card-h"><span className="mono muted">{g.id}</span><h3>{g.name}</h3>{g.stretch ? <Badge tone="outline">Stretch</Badge> : null}</div>
            <div className="scroll-x">
              <table className="table">
                <thead><tr><th>ID</th><th>Field</th><th>What it captures</th><th className="hide-sm">Format</th><th className="hide-sm">Can be absent</th></tr></thead>
                <tbody>
                  {FIELDS.filter((f) => f.group === g.id).map((f) => (
                    <tr key={f.id}>
                      <td className="mono">{f.id}</td>
                      <td style={{ fontWeight: 500, whiteSpace: 'nowrap' }}>{f.label}</td>
                      <td>{f.capture}</td>
                      <td className="hide-sm muted">{f.format}</td>
                      <td className="hide-sm">{f.na_allowed ? 'Yes' : 'No'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
