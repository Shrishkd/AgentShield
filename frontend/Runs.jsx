import React, {useEffect, useMemo, useState} from 'react';
import {Copy, Empty, EventFacts, Icon, Pager, Seg, Skeleton, Status, Time, human, ms, useHotkeys, useQuery} from './ui';

/** Tree order within the loaded page: each span's events, then its child spans by start time. */
function layout(events) {
  const rows = events.map(e => {
    const end = Date.parse(e.timestamp);
    return {e, end, start: end - (e.duration_ms || 0)};
  });
  const bySpan = new Map();
  const parentOf = new Map();
  for (const r of rows) {
    if (!bySpan.has(r.e.span_id)) bySpan.set(r.e.span_id, []);
    bySpan.get(r.e.span_id).push(r);
    if (r.e.parent_span_id) parentOf.set(r.e.span_id, r.e.parent_span_id);
  }
  const children = new Map();
  const roots = [];
  for (const span of bySpan.keys()) {
    const parent = parentOf.get(span);
    if (parent && parent !== span && bySpan.has(parent)) {
      if (!children.has(parent)) children.set(parent, []);
      children.get(parent).push(span);
    } else roots.push(span);
  }
  const first = span => Math.min(...bySpan.get(span).map(r => r.start));
  const byStart = (a, b) => first(a) - first(b);
  const out = [];
  const seen = new Set();
  const visit = (span, depth) => {
    if (seen.has(span)) return;
    seen.add(span);
    bySpan.get(span).sort((a, b) => (a.e.event_type === 'span_started' ? -1 : 0) - (b.e.event_type === 'span_started' ? -1 : 0) || a.start - b.start)
      .forEach(r => out.push({...r, depth: Math.min(depth, 8)}));
    (children.get(span) || []).sort(byStart).forEach(child => visit(child, depth + 1));
  };
  roots.sort(byStart).forEach(span => visit(span, 0));
  for (const span of bySpan.keys()) visit(span, 0); // spans caught in a parent cycle
  return out;
}

function Waterfall({rows, focus, setFocus}) {
  const start = Math.min(...rows.map(r => r.start));
  const span = Math.max(1, Math.max(...rows.map(r => r.end)) - start);
  return <div className="waterfall">
    <div className="wf-ruler" aria-hidden="true"><span/>
      <div>{[0, .25, .5, .75, 1].map(t => <span key={t} style={{left: t * 100 + '%'}}>{ms(span * t)}</span>)}</div><span/></div>
    <ol>{rows.map(({e, start: s, depth}) => {
      const point = e.duration_ms == null;
      return <li key={e.event_id}>
        <button type="button" className={'wf-row s-' + e.status + (depth ? '' : ' root') + (focus === e.event_id ? ' on' : '')} style={{'--depth': depth}}
          aria-pressed={focus === e.event_id} onClick={() => setFocus(focus === e.event_id ? null : e.event_id)}>
          <span className="wf-label"><span className="wf-op">{e.operation}</span><span className="wf-type">{human(e.event_type)}</span></span>
          <span className="wf-track"><i className={point ? 'point' : ''} style={{
            left: (s - start) / span * 100 + '%', width: point ? undefined : Math.max(.35, e.duration_ms / span * 100) + '%'}}/></span>
          <span className="wf-dur num">{ms(e.duration_ms)}</span>
        </button></li>;
    })}</ol>
  </div>;
}

function Pulse({runs, active, choose}) {
  if (runs.length < 2) return null;
  const max = Math.max(1, ...runs.map(r => r.event_count));
  return <div className="pulse" aria-label="Activity of the listed runs, oldest first">
    {[...runs].reverse().map(r => <button key={r.run_id} type="button" className={'tick s-' + r.status + (active?.run_id === r.run_id ? ' on' : '')}
      style={{'--h': .22 + .78 * Math.sqrt(r.event_count / max)}} onClick={() => choose(r.run_id)}
      title={r.run_id.slice(0, 8) + ' · ' + r.status + ' · ' + r.event_count + ' events'} aria-label={'Run ' + r.run_id.slice(0, 8) + ', ' + r.status}/>)}
  </div>;
}

export default function Runs({token, revision, register}) {
  const [status, setStatus] = useState('');
  const [offset, setOffset] = useState(0);
  const [selected, select] = useState(null);
  const [eventOffset, setEventOffset] = useState(0);
  const [focus, setFocus] = useState(null);
  const runs = useQuery('/v1/runs?limit=21&offset=' + offset + (status ? '&status=' + status : ''), token, revision);
  const list = runs.data?.slice(0, 20) || [];
  const active = list.find(r => r.run_id === selected) || list[0];
  const detail = useQuery(active && '/v1/runs/' + active.run_id + '?offset=' + eventOffset, token, revision);
  const events = detail.data?.events || [];
  const rows = useMemo(() => layout(events), [events]);
  const focused = events.find(e => e.event_id === focus);

  function choose(id) {select(id); setEventOffset(0); setFocus(null);}
  function filter(value) {setStatus(value); setOffset(0); select(null); setEventOffset(0); setFocus(null);}
  function move(step) {
    if (!list.length) return;
    const next = list[Math.min(list.length - 1, Math.max(0, list.indexOf(active) + step))];
    choose(next.run_id);
  }
  useHotkeys({j: () => move(1), k: () => move(-1), Escape: () => setFocus(null)});
  useEffect(() => {
    register([['', 'Show all runs'], ['ok', 'Show OK runs'], ['error', 'Show failed runs']].map(([value, label]) =>
      ({id: 'runs-' + value, group: 'Filter', label, run: () => filter(value)})));
    return () => register([]);
  }, []);

  const errors = list.filter(r => r.status === 'error').length;
  const windowMs = rows.length ? Math.max(...rows.map(r => r.end)) - Math.min(...rows.map(r => r.start)) : null;
  const failedEvents = events.filter(e => e.status === 'error').length;

  return <div className={'workspace' + (focused ? ' with-inspector' : '')}>
    <section className="rail" aria-label="Runs">
      <header className="rail-head">
        <div className="rail-title"><h2>Runs</h2><span className="count num">{list.length}{runs.data?.length > 20 && '+'}</span>
          {errors > 0 && <span className="count err num">{errors} failed</span>}</div>
        <Seg label="Observed status" value={status} onChange={filter} options={[['', 'All'], ['ok', 'OK'], ['error', 'Error']]}/>
      </header>
      <Pulse runs={list} active={active} choose={choose}/>
      <div className={'rows' + (runs.loading && runs.data ? ' refreshing' : '')}>
        {runs.error ? <p role="alert" className="error-text">{runs.error}</p> : !runs.data ? <Skeleton/> :
          !list.length ? <Empty title="No runs yet">{status ? 'Nothing matches this filter.' : 'Send telemetry with the SDK and runs will appear here.'}</Empty> :
          list.map(r => <button key={r.run_id} type="button" className={'row' + (active?.run_id === r.run_id ? ' on' : '')}
            aria-pressed={active?.run_id === r.run_id} onClick={() => choose(r.run_id)}>
            <Status value={r.status}/><code>{r.run_id.slice(0, 8)}</code>
            <span className="row-meta"><span className="num">{r.event_count} ev</span><Time value={r.last_event_at}/></span>
          </button>)}
      </div>
      <Pager offset={offset} size={20} next={runs.data?.length > 20} move={n => {setOffset(n); select(null); setFocus(null);}}/>
    </section>

    <section className="stage" aria-label="Span timeline">
      {!active ? <Empty title="Select a run" icon="runs">Its spans and checks appear here as a waterfall.</Empty> : <>
        <header className="stage-head">
          <div><span className="eyebrow">Run</span><h2><Copy value={active.run_id}/></h2></div>
          <dl className="facts">
            <div><dt>Status</dt><dd><Status value={active.status}/></dd></div>
            <div><dt>Events</dt><dd className="num">{active.event_count}</dd></div>
            <div><dt>Window</dt><dd className="num">{ms(windowMs)}</dd></div>
            <div><dt>Failed</dt><dd className={'num' + (failedEvents ? ' err' : '')}>{failedEvents}</dd></div>
            <div><dt>Last event</dt><dd><Time value={active.last_event_at}/></dd></div>
          </dl>
        </header>
        {detail.error ? <p role="alert" className="error-text">{detail.error}</p> : !detail.data ? <Skeleton rows={8}/> :
          !rows.length ? <Empty title="No events on this page"/> : <>
            <Waterfall rows={rows} focus={focus} setFocus={setFocus}/>
            <Pager offset={eventOffset} size={100} total={detail.data.run.event_count}
              next={eventOffset + 100 < detail.data.run.event_count} move={n => {setEventOffset(n); setFocus(null);}}/>
          </>}
        <p className="hint"><kbd>J</kbd><kbd>K</kbd> move between runs · click a span to inspect it</p>
      </>}
    </section>

    {focused && <aside className="inspector" aria-label="Event inspector">
      <header><div><span className="eyebrow">Event</span><h3>{focused.operation}</h3></div>
        <button type="button" className="ghost icon-only" aria-label="Close inspector" onClick={() => setFocus(null)}><Icon name="x"/></button></header>
      <EventFacts event={focused} onParent={events.some(e => e.span_id === focused.parent_span_id) ?
        () => setFocus(events.find(e => e.span_id === focused.parent_span_id).event_id) : undefined}/>
    </aside>}
  </div>;
}
