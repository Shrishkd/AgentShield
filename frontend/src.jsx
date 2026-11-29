import React, {useEffect, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import './style.css';
import Incidents from './Incidents';
import Runs from './Runs';
import {Icon, useHotkeys} from './ui';

const LIVE_MS = 5000;

function transition(update) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (document.startViewTransition && !calm) document.startViewTransition(() => flushSync(update));
  else update();
}

function Connect({fleet, setFleet, connect}) {
  const [shown, show] = useState(false);
  const [pending, busy] = useState(false);
  const [error, report] = useState('');
  async function submit(e) {
    e.preventDefault();
    const key = e.currentTarget.elements.key.value.trim();
    if (!key) {report('Enter an access key to continue.'); return;}
    busy(true);
    report('');
    try {
      const response = await fetch(fleet ? '/v1/fleet/apps' : '/v1/runs?limit=1', {headers: {Authorization: 'Bearer ' + key}, cache: 'no-store'});
      if (!response.ok) throw Error([401, 403].includes(response.status) ? 'Key rejected. Check the key and the access mode.' : 'Connection failed (' + response.status + ').');
      await response.json();
      transition(() => connect(key));
    } catch (err) {report(err instanceof TypeError || err instanceof SyntaxError ? 'Unable to reach the AgentShield collector.' : err.message);}
    finally {busy(false);}
  }
  return <main className="connect">
    <div className="signal" aria-hidden="true">{Array.from({length: 9}, (_, i) => <i key={i} style={{'--i': i}}/>)}</div>
    <form className="connect-card" onSubmit={submit}>
      <div className="wordmark"><span className="logo"><Icon name="shield" size={22}/></span>AgentShield</div>
      <h1>Observe agents.<br/><span>Explain failures.</span></h1>
      <p className="lead">Telemetry, incidents and evidence-backed investigations for your agent applications. Nothing leaves this machine.</p>
      <div className="seg wide" role="radiogroup" aria-label="Access mode">
        {[['Application', false], ['Fleet viewer', true]].map(([label, value]) =>
          <button key={label} type="button" role="radio" aria-checked={fleet === value} disabled={pending}
            onClick={() => {setFleet(value); report('');}}><Icon name={value ? 'layers' : 'runs'} size={14}/>{label}</button>)}
      </div>
      <p className="mode-note">{fleet ? 'Read-only incidents across every registered application.' : 'Runs, span timelines, incidents and investigations for one application.'}</p>
      <label className="field"><span>{fleet ? 'Fleet viewer key' : 'Application key'}</span>
        <span className="key-field"><Icon name="key" size={15}/>
          <input name="key" type={shown ? 'text' : 'password'} placeholder="Paste key" required autoComplete="off" autoFocus disabled={pending} onChange={() => report('')}/>
          <button type="button" className="ghost icon-only" aria-label={shown ? 'Hide key' : 'Show key'} onClick={() => show(!shown)}><Icon name={shown ? 'hidden' : 'eye'} size={15}/></button>
        </span></label>
      {error && <p role="alert" className="error-text">{error}</p>}
      <button className="primary block" disabled={pending}>{pending ? 'Connecting…' : 'Connect'}<Icon name="arrow" size={15}/></button>
      <p className="memory"><Icon name="lock" size={13}/>Held in memory only. Reloading or disconnecting forgets it.</p>
    </form>
  </main>;
}

function Palette({open, close, commands}) {
  const dialog = useRef(null);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const node = dialog.current;
    if (open && !node.open) {setQuery(''); setIndex(0); node.showModal();}
    else if (!open && node.open) node.close();
  }, [open]);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const items = commands.filter(c => words.every(w => (c.group + ' ' + c.label).toLowerCase().includes(w)));
  function run(command) {close(); setTimeout(command.run, 0);}
  function onKey(e) {
    if (e.key === 'ArrowDown') {e.preventDefault(); setIndex(Math.min(index + 1, items.length - 1));}
    else if (e.key === 'ArrowUp') {e.preventDefault(); setIndex(Math.max(index - 1, 0));}
    else if (e.key === 'Enter' && items[index]) {e.preventDefault(); run(items[index]);}
  }
  return <dialog ref={dialog} className="palette" aria-label="Command palette" onClose={close}
    onClick={e => {if (e.target === dialog.current) close();}}>
    <div className="palette-box">
      <div className="palette-input"><Icon name="search" size={16}/>
        <input value={query} onChange={e => {setQuery(e.target.value); setIndex(0);}} onKeyDown={onKey}
          placeholder="Search commands" aria-label="Search commands" aria-controls="palette-list" autoFocus/><kbd>esc</kbd></div>
      <ul id="palette-list" role="listbox">{items.map((c, n) =>
        <li key={c.id} role="option" aria-selected={n === index} onMouseMove={() => setIndex(n)} onClick={() => run(c)}>
          <span className="p-group">{c.group}</span><span className="p-label">{c.label}</span>{c.hint && <kbd>{c.hint}</kbd>}</li>)}
        {!items.length && <li className="p-none">No matching command</li>}</ul>
      <footer><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>↵</kbd> run</span><span><kbd>/</kbd> or <kbd>Ctrl K</kbd> open</span></footer>
    </div>
  </dialog>;
}

function App() {
  const [token, setToken] = useState('');
  const [fleet, setFleet] = useState(false);
  const [view, setView] = useState('runs');
  const [revision, setRevision] = useState(0);
  const [live, setLive] = useState(false);
  const [palette, setPalette] = useState(false);
  const [local, register] = useState([]);
  const [theme, setTheme] = useState(() => {
    try {return localStorage.getItem('agentshield-theme') || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');}
    catch {return 'dark';}
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {localStorage.setItem('agentshield-theme', theme);} catch { /* storage disabled */ }
  }, [theme]);
  useEffect(() => {
    if (!live || !token) return;
    const timer = setInterval(() => setRevision(r => r + 1), LIVE_MS);
    return () => clearInterval(timer);
  }, [live, token]);
  useEffect(() => {
    function onKey(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {e.preventDefault(); setPalette(p => !p);}
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const page = fleet ? 'incidents' : view;
  const go = target => {if (token && !(fleet && target === 'runs')) transition(() => setView(target));};
  const refresh = () => setRevision(r => r + 1);
  const toggleTheme = () => transition(() => setTheme(t => t === 'dark' ? 'light' : 'dark'));
  const disconnect = () => transition(() => {setToken(''); setLive(false); setView('runs');});
  useHotkeys({
    '/': () => setPalette(true), t: toggleTheme,
    ...(token && {1: () => go('runs'), 2: () => go('incidents'), r: refresh, l: () => setLive(v => !v)}),
  });

  const commands = [
    ...(token ? [
      ...(!fleet ? [{id: 'go-runs', group: 'Go to', label: 'Runs', hint: '1', run: () => go('runs')}] : []),
      {id: 'go-incidents', group: 'Go to', label: 'Incidents', hint: '2', run: () => go('incidents')},
      {id: 'refresh', group: 'Data', label: 'Refresh now', hint: 'R', run: refresh},
      {id: 'live', group: 'Data', label: live ? 'Pause live updates' : 'Start live updates every 5 s', hint: 'L', run: () => setLive(v => !v)},
      ...local,
    ] : []),
    {id: 'theme', group: 'Appearance', label: 'Switch to ' + (theme === 'dark' ? 'light' : 'dark') + ' theme', hint: 'T', run: toggleTheme},
    ...(token ? [{id: 'disconnect', group: 'Session', label: 'Disconnect and forget key', run: disconnect}] : []),
  ];

  return <>
    {!token ? <Connect fleet={fleet} setFleet={setFleet} connect={setToken}/> : <div className="app">
      <header className="bar">
        <div className="bar-brand"><span className="logo"><Icon name="shield" size={17}/></span><b>AgentShield</b>
          <span className="scope">{fleet ? 'fleet · read only' : 'application'}</span></div>
        <nav className="views" aria-label="Views">
          {[['runs', 'Runs', 'runs'], ['incidents', 'Incidents', 'incident']].map(([id, label, icon]) =>
            <button key={id} type="button" aria-current={page === id ? 'page' : undefined} disabled={fleet && id === 'runs'}
              onClick={() => go(id)} title={fleet && id === 'runs' ? 'Runs need an application key' : label}>
              <Icon name={icon} size={15}/>{label}</button>)}
        </nav>
        <div className="bar-tools">
          <button type="button" className={'live' + (live ? ' on' : '')} aria-pressed={live} onClick={() => setLive(!live)}
            title="Refresh every 5 seconds (L)"><i aria-hidden="true"/>Live</button>
          <button type="button" className="ghost icon-only" onClick={refresh} aria-label="Refresh now" title="Refresh (R)"><Icon name="refresh" size={15}/></button>
          <button type="button" className="ghost palette-trigger" onClick={() => setPalette(true)}><Icon name="search" size={14}/>
            <span>Commands</span><kbd>Ctrl K</kbd></button>
          <button type="button" className="ghost icon-only" onClick={toggleTheme} aria-label="Toggle theme" title="Theme (T)">
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={15}/></button>
          <button type="button" className="ghost" onClick={disconnect}>Disconnect</button>
        </div>
      </header>
      <main className="view">{page === 'runs'
        ? <Runs token={token} revision={revision} register={register}/>
        : <Incidents token={token} fleet={fleet} revision={revision} register={register} changed={refresh}/>}</main>
    </div>}
    <Palette open={palette} close={() => setPalette(false)} commands={commands}/>
  </>;
}

createRoot(document.getElementById('root')).render(<App/>);
