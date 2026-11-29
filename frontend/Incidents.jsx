import React, {useEffect, useRef, useState} from 'react';
import Investigation from './Investigation';
import {Copy, Empty, EventFacts, Icon, Pager, Seg, Skeleton, Status, Time, human, useHotkeys, useQuery} from './ui';

const categories = ['invalid_schema', 'timeout', 'tool_exception', 'verification_failed', 'escaped_claim', 'missing_citation',
  'invalid_citation', 'slow_span', 'retry_limit', 'execution_error'];
const verbs = {acknowledged: 'Acknowledge', resolved: 'Resolve', open: 'Reopen'};
const next = {open: ['acknowledged', 'resolved'], acknowledged: ['resolved', 'open'], resolved: ['open']};

/** Status changes need the local administrator key, which is cleared from the field on use. */
function Lifecycle({incident, changed}) {
  const [target, setTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const secret = useRef(null);
  useEffect(() => {setTarget(null); setError('');}, [incident.incident_id, incident.status]);
  async function apply(e) {
    e.preventDefault();
    const key = secret.current.value.trim();
    secret.current.value = '';
    if (!key) {setError('Enter the local administrator key.'); return;}
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/v1/incidents/' + incident.incident_id, {method: 'PATCH',
        headers: {Authorization: 'Bearer ' + key, 'Content-Type': 'application/json'}, body: JSON.stringify({status: target})});
      if (!res.ok) throw Error(res.status === 401 ? 'Administrator key rejected.' : 'Update failed (' + res.status + ').');
      setTarget(null);
      changed();
    } catch (err) {setError(err.message);}
    finally {setBusy(false);}
  }
  return <div className="lifecycle">
    <div className="lc-buttons">{(next[incident.status] || []).map(state =>
      <button key={state} type="button" className={target === state ? 'on' : ''} aria-expanded={target === state}
        onClick={() => {setTarget(target === state ? null : state); setError('');}}>{verbs[state]}</button>)}</div>
    {target && <form className="authorize" onSubmit={apply}>
      <Icon name="lock" size={14}/>
      <input ref={secret} type="password" autoComplete="off" placeholder="Administrator key" aria-label="Administrator key" autoFocus/>
      <button className="primary" disabled={busy}>{busy ? 'Saving…' : verbs[target]}</button>
    </form>}
    {error && <p role="alert" className="error-text">{error}</p>}
  </div>;
}

function EvidenceItem({event, reason}) {
  const [open, setOpen] = useState(false);
  return <li className={'evidence' + (open ? ' open' : '')}>
    <button type="button" className="ev-head" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Status value={event.status}/><span className="ev-op">{event.operation}</span>
      <span className="ev-reason">{reason}</span><Time value={event.timestamp}/>
    </button>
    {open && <div className="ev-body"><EventFacts event={event}/></div>}
  </li>;
}

export default function Incidents({token, fleet = false, revision, register, changed}) {
  const [filters, setFilters] = useState({status: '', severity: '', category: '', app_id: ''});
  const [offset, setOffset] = useState(0);
  const [selected, select] = useState(null);
  const [evidenceOffset, setEvidenceOffset] = useState(0);
  const [tab, setTab] = useState('evidence');
  const params = new URLSearchParams({offset, limit: 21});
  for (const [name, value] of Object.entries(filters)) if (value) params.set(name, value);
  const base = fleet ? '/v1/fleet/incidents' : '/v1/incidents';
  const apps = useQuery(fleet && '/v1/fleet/apps', token, revision);
  const list = useQuery(base + '?' + params, token, revision);
  const visible = list.data?.slice(0, 20) || [];
  const active = visible.find(i => i.incident_id === selected) || visible[0];
  const detail = useQuery(active && base + '/' + active.incident_id + '?offset=' + evidenceOffset +
    (fleet ? '&app_id=' + encodeURIComponent(active.app_id) : ''), token, revision);

  function choose(id) {select(id); setEvidenceOffset(0);}
  function filter(name, value) {setFilters(f => ({...f, [name]: value})); setOffset(0); select(null); setEvidenceOffset(0);}
  function move(step) {
    if (!visible.length) return;
    choose(visible[Math.min(visible.length - 1, Math.max(0, visible.indexOf(active) + step))].incident_id);
  }
  useHotkeys({j: () => move(1), k: () => move(-1)});
  useEffect(() => {
    register([
      ...[['', 'Show all incidents'], ['open', 'Show open incidents'], ['acknowledged', 'Show acknowledged incidents'],
        ['resolved', 'Show resolved incidents']].map(([value, label]) => ({id: 'st-' + value, group: 'Filter', label, run: () => filter('status', value)})),
      ...[['high', 'Show high severity'], ['medium', 'Show medium severity'], ['', 'Show every severity']].map(([value, label]) =>
        ({id: 'sev-' + value, group: 'Filter', label, run: () => filter('severity', value)})),
    ]);
    return () => register([]);
  }, []);

  const open = visible.filter(i => i.status === 'open').length;
  const high = visible.filter(i => i.severity === 'high').length;
  const showInvestigation = !fleet && tab === 'investigation';

  return <div className="workspace">
    <section className="rail" aria-label="Incidents">
      <header className="rail-head">
        <div className="rail-title"><h2>Incidents</h2><span className="count num">{visible.length}{list.data?.length > 20 && '+'}</span>
          {open > 0 && <span className="count err num">{open} open</span>}{high > 0 && <span className="count warn num">{high} high</span>}</div>
        <Seg label="Incident status" value={filters.status} onChange={v => filter('status', v)}
          options={[['', 'All'], ['open', 'Open'], ['acknowledged', 'Ack'], ['resolved', 'Resolved']]}/>
        <div className="selects">
          <label><span>Severity</span><select value={filters.severity} onChange={e => filter('severity', e.target.value)}>
            <option value="">Any</option><option value="high">High</option><option value="medium">Medium</option></select></label>
          <label><span>Category</span><select value={filters.category} onChange={e => filter('category', e.target.value)}>
            <option value="">Any</option>{categories.map(c => <option key={c} value={c}>{human(c)}</option>)}</select></label>
          {fleet && <label><span>Application</span><select value={filters.app_id} onChange={e => filter('app_id', e.target.value)}>
            <option value="">Any</option>{(apps.data || []).map(a => <option key={a} value={a}>{a}</option>)}</select></label>}
        </div>
      </header>
      <div className={'rows' + (list.loading && list.data ? ' refreshing' : '')}>
        {list.error ? <p role="alert" className="error-text">{list.error}</p> : !list.data ? <Skeleton/> :
          !visible.length ? <Empty icon="incident" title="No incidents">Nothing matches these filters. Healthy runs do not open incidents.</Empty> :
          visible.map(i => <button key={i.incident_id} type="button" className={'row incident-row sev-' + i.severity + (active === i ? ' on' : '')}
            aria-pressed={active === i} onClick={() => choose(i.incident_id)}>
            <span className="sev" aria-label={i.severity + ' severity'}/>
            <span className="row-main"><strong>{human(i.category)}</strong>
              <small>{fleet && <>{i.app_id} · </>}{human(i.status)} · <Time value={i.last_seen}/></small></span>
            <span className="row-meta num" title="Evidence events">{i.evidence_count}</span>
          </button>)}
      </div>
      <Pager offset={offset} size={20} next={list.data?.length > 20} move={n => {setOffset(n); select(null);}}/>
    </section>

    <section className="stage" aria-label="Incident detail">
      {!active ? <Empty icon="incident" title="Select an incident">Evidence, investigation and repair review appear here.</Empty> : <>
        <header className="stage-head">
          <div className="title-line">
            <div><span className="eyebrow">{fleet ? active.app_id : 'Incident'}</span><h2 className="headline">{human(active.category)}</h2></div>
            <div className="chips"><span className={'chip sev-' + active.severity}>{active.severity}</span><Status value={active.status}/></div>
          </div>
          <dl className="facts">
            <div><dt>Incident</dt><dd><Copy value={active.incident_id} label={active.incident_id.slice(0, 8)}/></dd></div>
            <div><dt>Run</dt><dd><Copy value={active.run_id} label={active.run_id.slice(0, 8)}/></dd></div>
            <div><dt>First seen</dt><dd><Time value={active.first_seen}/></dd></div>
            <div><dt>Last seen</dt><dd><Time value={active.last_seen}/></dd></div>
            <div><dt>Evidence</dt><dd className="num">{active.evidence_count}</dd></div>
          </dl>
          <Lifecycle incident={active} changed={changed}/>
        </header>

        {!fleet && <div className="tabs" role="tablist" aria-label="Incident sections">
          {[['evidence', 'Evidence'], ['investigation', 'Investigation & repair']].map(([id, label]) =>
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}
        </div>}

        {showInvestigation ? <Investigation key={active.incident_id} incidentId={active.incident_id} token={token}/> :
          detail.error ? <p role="alert" className="error-text">{detail.error}</p> : !detail.data ? <Skeleton rows={4}/> : <>
            <ol className="evidence-list">{detail.data.evidence.map(({event, reason}) =>
              <EvidenceItem key={event.event_id} event={event} reason={reason}/>)}</ol>
            <Pager offset={evidenceOffset} size={100} total={detail.data.incident.evidence_count}
              next={evidenceOffset + 100 < detail.data.incident.evidence_count} move={setEvidenceOffset}/>
          </>}
      </>}
    </section>
  </div>;
}
