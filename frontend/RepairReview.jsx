import React, {useEffect, useRef, useState} from 'react';
import {Copy, Icon, human} from './ui';

export default function RepairReview({report, token}) {
  const base = '/v1/incidents/' + report.incident_id;
  const version = '?investigation_id=' + report.investigation_id;
  const [review, setReview] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const secret = useRef(null);
  useEffect(() => {
    const abort = new AbortController();
    (async () => {
      try {
        const res = await fetch(base + '/proposal' + version, {headers: {Authorization: 'Bearer ' + token}, signal: abort.signal});
        if (res.ok) setReview(await res.json());
        else if (res.status !== 404) throw Error('Could not load proposal.');
      } catch (e) {if (!abort.signal.aborted) setError(e.message);}
      finally {if (!abort.signal.aborted) setBusy(false);}
    })();
    return () => abort.abort();
  }, [base, version, token]);

  async function act(action) {
    setError('');
    setBusy(true);
    try {
      let url = base + '/proposals' + version;
      let key = token, body;
      if (action !== 'plan') {
        key = secret.current.value.trim();
        if (!key) throw Error('Enter the local administrator key to record this action.');
        secret.current.value = '';
        url = '/v1/proposals/' + review.proposal.proposal_id + (action === 'verify' ? '/verify' : '/decision');
        body = action === 'verify' ? {request_id: crypto.randomUUID(), bundle_digest: review.proposal.bundle_digest}
          : {choice: action, verification_id: review.replay?.verification_id || null};
      }
      const res = await fetch(url, {method: 'POST', headers: {Authorization: 'Bearer ' + key, 'Content-Type': 'application/json'},
        body: body && JSON.stringify(body)});
      if (!res.ok) throw Error((await res.json()).detail || 'Request failed.');
      const data = await res.json();
      if (action === 'plan') setReview(data);
      else if (action === 'verify') setReview({...review, replay: data, verification_status: data.result.verdict});
      else setReview({...review, decision: data});
    } catch (e) {setError(e.message);}
    finally {setBusy(false);}
  }

  const p = review?.proposal;
  const verification = review?.verification_status;
  const replayable = Boolean(p?.bundle_digest) && verification === 'unverified';
  const steps = [
    ['Proposal', p ? 'done' : 'current'],
    ['Sandbox replay', !p ? 'todo' : verification === 'passed' ? 'done' : verification === 'failed' ? 'failed' : !p.bundle_digest ? 'skipped' : 'current'],
    ['Decision', review?.decision ? 'done' : p ? 'current' : 'todo'],
  ];

  return <section className="repair" aria-label="Repair review" aria-busy={busy}>
    <div className="section-head">
      <div><span className="eyebrow">Repair review</span><h3>{p ? p.summary : 'No proposal yet'}</h3></div>
    </div>
    <ol className="steps">{steps.map(([label, state], i) => <li key={label} className={'step ' + state}>
      <span className="step-dot num">{state === 'done' ? <Icon name="check" size={12}/> : state === 'failed' ? <Icon name="x" size={12}/> : i + 1}</span>
      <span>{label}</span><small>{state === 'skipped' ? 'unavailable' : state}</small></li>)}</ol>

    {!p ? <div className="repair-start">
      <p className="lead">Draft a configuration change for this incident. Nothing is applied to any application automatically.</p>
      <button type="button" className="primary" disabled={busy} onClick={() => act('plan')}>Prepare proposal</button>
    </div> : <>
      {p.change && <div className="diff" aria-label="Proposed setting change">
        <code className="setting">{p.change.setting}</code>
        <span className="before">{String(p.change.before)}</span><Icon name="arrow" size={14}/><span className="after">{String(p.change.after)}</span>
      </div>}
      <dl className="facts">
        <div><dt>Risk</dt><dd>{p.risk}</dd></div>
        <div><dt>Fixture</dt><dd>{p.fixture_id ?? <span className="muted">none bound</span>}</dd></div>
        <div><dt>Verification</dt><dd><span className={'verdict v-' + verification}>{verification}</span></dd></div>
      </dl>
      <details className="quiet"><summary>Evidence and fixture bundle</summary>
        <dl className="kv">
          <dt>Bundle digest</dt><dd>{p.bundle_digest ? <Copy value={p.bundle_digest} label={p.bundle_digest.slice(0, 16) + '…'}/> : <span className="muted">No bound replay fixture</span>}</dd>
          {p.evidence.map((e, i) => <React.Fragment key={e.event_id}><dt>{i ? '' : 'Source events'}</dt><dd><Copy value={e.event_id}/></dd></React.Fragment>)}
        </dl>
      </details>

      {review.replay && <div className="replay">
        <p className="replay-reason"><Icon name="sandbox" size={15}/>{review.replay.result.reason}</p>
        {review.replay.result.cases.length > 0 && <div className="table-wrap"><table>
          <thead><tr><th>Case</th><th>Expected</th><th>Baseline</th><th>Candidate</th></tr></thead>
          <tbody>{review.replay.result.cases.map(c => <tr key={c.name}>
            <td>{human(c.name)}</td><td>{c.expected}</td>
            <td className={c.baseline === c.expected ? 'match' : 'miss'}>{c.baseline}</td>
            <td className={c.candidate === c.expected ? 'match' : 'miss'}>{c.candidate}</td></tr>)}</tbody>
        </table></div>}
      </div>}

      {!p.bundle_digest && !review.decision && <p className="note"><Icon name="info" size={15}/>
        No replay fixture is bound to this incident, so the change cannot be verified in the sandbox and can only be rejected or left undecided.</p>}

      {review.decision ? <p className="decided"><Icon name="check" size={15}/>Decision recorded · <strong>{review.decision.choice}</strong> · {review.decision.actor}</p> :
        <div className="authorize-block">
          <label className="field"><span>Administrator key</span>
            <span className="key-field"><Icon name="lock" size={14}/><input type="password" autoComplete="off" ref={secret} placeholder="Required for replay and decisions"/></span></label>
          <div className="actions">
            <button type="button" className={replayable ? 'primary' : ''} disabled={busy || !p.bundle_digest || verification !== 'unverified'}
              onClick={() => act('verify')}><Icon name="sandbox" size={14}/>Authorize fixture replay</button>
            <button type="button" className={verification === 'passed' ? 'primary' : ''} disabled={busy || verification !== 'passed'}
              onClick={() => act('accept')}>Accept proposal</button>
            <button type="button" className="danger" disabled={busy} onClick={() => act('reject')}>Reject</button>
          </div>
          <p className="muted small">The key field clears after each action. Accepting records a review decision; application changes still require a separate manual edit.</p>
        </div>}
    </>}
    {error && <p role="alert" className="error-text">{error}</p>}
  </section>;
}
