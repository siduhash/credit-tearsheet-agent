import { useEffect, useState } from 'react';
import { Link } from '../lib/router.js';
import { list, subscribe } from '../lib/store.js';
import { Icon } from '../ui/icons.jsx';
import { useTitle } from '../ui/kit.jsx';
import { AnalysesTable } from './Home.jsx';

export function Analyses() {
  const [items, setItems] = useState(null);
  const [q, setQ] = useState('');
  useTitle('Analyses');
  useEffect(() => {
    const refresh = () => list().then(setItems);
    refresh();
    return subscribe(refresh);
  }, []);
  const shown = (items || []).filter((s) => !q || `${s.title} ${s.document} ${s.company}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <div className="topbar">
        <div className="crumbs"><b>Analyses</b></div>
        <div className="actions"><Link to="/" className="btn primary"><Icon name="plus" />New analysis</Link></div>
      </div>
      <div className="page">
        <div className="sheet-tools">
          <input className="input" type="search" placeholder="Filter by company or document" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 320, maxWidth: '100%' }} aria-label="Filter analyses" />
          <span className="muted" style={{ fontSize: 12.5 }}>Saved in this browser</span>
        </div>
        {items === null ? <div className="empty"><span className="spinner" /></div> : shown.length ? <AnalysesTable items={shown} /> : (
          <div className="card"><div className="empty"><Icon name="list" /><b>{items.length ? 'No analyses match' : 'No analyses yet'}</b><Link to="/">Start one</Link></div></div>
        )}
      </div>
    </>
  );
}
