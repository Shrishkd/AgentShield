import React, {useEffect, useState} from 'react';
import RepairReview from './RepairReview';
import {Copy, Icon, Skeleton, human} from './ui';

const verdicts = {possible_contributor: 'Possible contributor identified', needs_more_telemetry: 'Needs more telemetry'};

export default function Investigation({incidentId, token}) {
  const base = '/v1/incidents/' + incidentId;
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const headers = {Authorization: 'Bearer ' + token};
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const res = await fetch(base + '/report', {headers, signal: controller.signal, cache: 'no-store'});
        if (res.ok) setReport(await res.json());
        else if (res.status !== 404) setError('Could not load the investigation.');
      } catch {
        if (!controller.signal.aborted) setError('Collector unavailable.');
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    load();
    return () => controller.abort();
  }, [base, token]);
  async function investigate() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(base + '/investigate', {method: 'POST', headers});
      if (!res.ok) {
        const messages = {409: 'An investigation is already running.', 429: 'Investigation budget reached. Retry in a minute.',
          503: 'Investigation interrupted. Retry to resume.'};
        throw Error(messages[res.status] || 'Investigation request failed.');
      }
      setReport(await res.json());
    } catch (e) {setError(e.message);}
    finally {setBusy(false);}
  }
  async function download() {
    try {
      const res = await fetch(base + '/report.md?investigation_id=' + report.investigation_id, {headers});
      if (!res.ok) throw Error();
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'incident-' + report.investigation_id + '.md';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {setError('Could not download the report.');}
  }

  return <section className="investigation" aria-label="Investigation" aria-busy={busy}>
    <div className="section-head">
      <div><span className="eyebrow">Investigation</span>
        <h3>{report ? verdicts[report.verdict] || human(report.verdict) : busy ? 'Loading…' : 'Not investigated yet'}</h3>
        {report && <p className="muted small">{report.findings.length} finding{report.findings.length === 1 ? '' : 's'} · ranked by {
          report.ranking === 'ollama' ? 'local model' : 'evidence order'}{report.model_attempts != null && ' · ' + report.model_attempts + ' model attempts'}</p>}
      </div>
      <div className="actions">
        <button type="button" className={report ? '' : 'primary'} disabled={busy} onClick={investigate}>
          {busy ? 'Working…' : report ? 'Re-check evidence' : 'Investigate'}</button>
        {report && <button type="button" onClick={download}><Icon name="download" size={14}/>Markdown</button>}
      </div>
    </div>
    {error && <p role="alert" className="error-text">{error}</p>}
    {!report && busy && <Skeleton rows={3}/>}
    {!report && !busy && <p className="lead">Runs triage, root-cause and policy review over this incident's telemetry.
      Each finding cites the exact events it relies on; nothing is inferred from prompts or outputs.</p>}
    {report && <>
      <ol className="findings">{report.findings.map((f, i) => <li key={i} className={'finding c-' + f.confidence}>
        <div className="f-meta"><span className="f-index num">{String(i + 1).padStart(2, '0')}</span>
          <span className="f-role">{human(f.role)}</span><span className="f-conf">{f.confidence}</span></div>
        <p>{f.statement}</p>
        <details><summary>{f.evidence.length} cited event{f.evidence.length === 1 ? '' : 's'}</summary>
          {f.evidence.map(e => <dl className="kv" key={e.event_id}>
            <dt>Event</dt><dd><Copy value={e.event_id}/></dd><dt>Trace</dt><dd><Copy value={e.trace_id}/></dd>
            <dt>Span</dt><dd><Copy value={e.span_id}/></dd></dl>)}
        </details>
      </li>)}</ol>
      {report.next_step && <div className="callout"><span className="eyebrow">Next step</span><p>{report.next_step}</p></div>}
      {report.limitations.length > 0 && <ul className="limits">{report.limitations.map(note => <li key={note}>{note}</li>)}</ul>}
      <RepairReview key={report.investigation_id} report={report} token={token}/>
    </>}
  </section>;
}
