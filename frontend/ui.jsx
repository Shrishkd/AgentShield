import React, {useEffect, useRef, useState} from 'react';

/** Fetch with the bearer key. Keeps the previous result visible while a refresh is in flight. */
export function useQuery(path, key, revision) {
  const [state, setState] = useState({});
  useEffect(() => {
    if (!key || !path) return;
    const abort = new AbortController();
    setState(s => s.path === path ? {...s, loading: true} : {path, loading: true});
    fetch(path, {headers: {Authorization: 'Bearer ' + key}, signal: abort.signal, cache: 'no-store'})
      .then(async response => {
        if (!response.ok) throw Error(response.status === 401 ? 'Key rejected for this access mode.' : 'Request failed (' + response.status + ').');
        return response.json();
      })
      .then(data => {if (!abort.signal.aborted) setState({path, data});})
      .catch(e => {if (!abort.signal.aborted) setState({path, error: e.message});});
    return () => abort.abort();
  }, [path, key, revision]);
  return state.path === path ? state : {loading: Boolean(path && key)};
}

/** Single-key shortcuts, ignored while typing or when a modifier is held. */
export function useHotkeys(map) {
  const current = useRef(map);
  current.current = map;
  useEffect(() => {
    function onKey(e) {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target.closest?.('input,textarea,select,[contenteditable],dialog')) return;
      const action = current.current[e.key];
      if (action) {e.preventDefault(); action(e);}
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

const paths = {
  shield: ['M12 2.5 20 6v5.5c0 4.6-3.4 8-8 10-4.6-2-8-5.4-8-10V6z', 'M7 12.5h2.6l1.4-3 2 6 1.4-3H17'],
  runs: ['M3 12h4l2.5-6 5 12 2.5-6h4'],
  incident: ['M12 3.5 21 19.5H3z', 'M12 10v4 M12 16.8v.2'],
  layers: ['m3 8 9-4.5L21 8l-9 4.5z', 'm3 12.5 9 4.5 9-4.5 M3 16.5 12 21l9-4.5'],
  key: ['M14.5 14a5.5 5.5 0 1 0-4.6-4.6L3 16.3V21h4.4v-2.6h2.7v-2.7z', 'M16 8.5v.1'],
  eye: ['M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12z', 'M12 14.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z'],
  hidden: ['m3 3 18 18', 'M10.6 5.6A10 10 0 0 1 12 5.5c6.2 0 10 6.5 10 6.5a17 17 0 0 1-2.6 3.3 M6.4 6.6C3.7 8.4 2 12 2 12s3.8 6.5 10 6.5c1.6 0 3-.4 4.3-1'],
  arrow: ['M4 12h15', 'm13 6 6 6-6 6'],
  lock: ['M5.5 10.5h13V21h-13z', 'M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3'],
  copy: ['M9 9h11v11H9z', 'M5 15H4V4h11v1'],
  check: ['m5 12.5 4.5 4.5L19 7.5'],
  search: ['M10.5 17.5a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'm20.5 20.5-5-5'],
  sun: ['M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M12 2.5v2 M12 19.5v2 M2.5 12h2 M19.5 12h2 M5.3 5.3l1.4 1.4 M17.3 17.3l1.4 1.4 M5.3 18.7l1.4-1.4 M17.3 6.7l1.4-1.4'],
  moon: ['M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a6.8 6.8 0 0 0 11 11z'],
  refresh: ['M19.5 10.5A7.7 7.7 0 0 0 5.6 7.4L4.5 9', 'M4.5 4v5h5', 'M4.5 13.5a7.7 7.7 0 0 0 13.9 3.1l1.1-1.6', 'M19.5 20v-5h-5'],
  x: ['M6 6l12 12 M18 6 6 18'],
  download: ['M12 4v11', 'm7 10 5 5 5-5', 'M5 20h14'],
  info: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 11v5.5 M12 7.8v.2'],
  command: ['M9 6v12 M15 6v12 M6 9h12 M6 15h12'],
  sandbox: ['M4 7.5 12 3l8 4.5v9L12 21l-8-4.5z', 'M4 7.5 12 12l8-4.5 M12 12v9'],
};

export function Icon({name, size = 16}) {
  return <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name].map(d => <path key={d} d={d}/>)}</svg>;
}

export const human = value => String(value).replaceAll('_', ' ');

export function ms(value) {
  if (value == null) return '—';
  if (value === 0) return '0 ms';
  if (value < 1) return value.toFixed(2) + ' ms';
  if (value < 1000) return Math.round(value) + ' ms';
  return (value / 1000).toFixed(value < 10000 ? 2 : 1) + ' s';
}

export function relative(timestamp) {
  const seconds = (Date.now() - Date.parse(timestamp)) / 1000;
  if (seconds < 45) return 'just now';
  if (seconds < 3600) return Math.round(seconds / 60) + 'm ago';
  if (seconds < 86400) return Math.round(seconds / 3600) + 'h ago';
  return Math.round(seconds / 86400) + 'd ago';
}

export function Time({value}) {
  return <time dateTime={value} title={new Date(value).toLocaleString()}>{relative(value)}</time>;
}

export function Copy({value, label}) {
  const [done, setDone] = useState(false);
  async function copy(e) {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      setTimeout(() => setDone(false), 1200);
    } catch { /* clipboard unavailable: the value stays selectable */ }
  }
  return <button type="button" className={'copy' + (done ? ' done' : '')} onClick={copy} title={done ? 'Copied' : 'Copy ' + value}>
    <code>{label ?? value}</code><Icon name={done ? 'check' : 'copy'} size={12}/></button>;
}

export function Status({value}) {
  return <span className={'status s-' + value}><i aria-hidden="true"/>{human(value)}</span>;
}

export function Seg({options, value, onChange, label}) {
  return <div className="seg" role="radiogroup" aria-label={label}>{options.map(([v, text]) =>
    <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}>{text}</button>)}</div>;
}

export function Pager({offset, size, next, move, total}) {
  if (!offset && !next) return null;
  return <nav className="pager" aria-label="Pagination">
    <button type="button" disabled={!offset} onClick={() => move(offset - size)} aria-label="Previous page"><Icon name="arrow" size={14}/></button>
    <span>{offset + 1}–{offset + size}{total != null && ' of ' + total}</span>
    <button type="button" disabled={!next} onClick={() => move(offset + size)} aria-label="Next page"><Icon name="arrow" size={14}/></button>
  </nav>;
}

export function Empty({icon = 'runs', title, children}) {
  return <div className="empty"><span className="empty-mark"><Icon name={icon} size={20}/></span><h3>{title}</h3>{children && <p>{children}</p>}</div>;
}

export function Skeleton({rows = 6}) {
  return <div className="skeleton" aria-label="Loading">{Array.from({length: rows}, (_, i) => <i key={i} style={{'--i': i}}/>)}</div>;
}

/** Identity and retained attributes for one sanitized event. */
export function EventFacts({event, onParent}) {
  const attributes = Object.entries(event.attributes || {});
  return <div className="facts-block">
    <dl className="kv">
      <dt>Status</dt><dd><Status value={event.status}/></dd>
      <dt>Type</dt><dd>{human(event.event_type)}</dd>
      <dt>Recorded</dt><dd>{new Date(event.timestamp).toLocaleString()}</dd>
      <dt>Duration</dt><dd className="num">{ms(event.duration_ms)}</dd>
    </dl>
    <h4>Identity</h4>
    <dl className="kv">
      <dt>Event</dt><dd><Copy value={event.event_id}/></dd>
      <dt>Span</dt><dd><Copy value={event.span_id}/></dd>
      <dt>Parent</dt><dd>{event.parent_span_id ? <><Copy value={event.parent_span_id}/>
        {onParent && <button type="button" className="link" onClick={onParent}>open</button>}</> : <span className="muted">root</span>}</dd>
      <dt>Trace</dt><dd><Copy value={event.trace_id}/></dd>
    </dl>
    <h4>Attributes</h4>
    {attributes.length ? <dl className="kv">{attributes.map(([name, value]) => <React.Fragment key={name}>
      <dt>{human(name)}</dt><dd className={'attr ' + (value === false ? 'neg' : value === true ? 'pos' : '')}>{String(value)}</dd>
    </React.Fragment>)}</dl> : <p className="muted small">No attributes retained. AgentShield keeps only allowlisted flags and counts.</p>}
  </div>;
}
