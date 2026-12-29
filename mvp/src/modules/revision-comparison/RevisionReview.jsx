import { useState } from 'react';
import { Badge, Button, Icon, useWorkspaceUi } from '../../ui.jsx';
import { aiAddressed, timestamp } from '../../shared.js';

const groups = [
  ['outstanding', 'Outstanding', 'amber'], ['new', 'New issues', 'rose'],
  ['unverified', 'Needs verification', 'blue'], ['resolved', 'Resolved', 'teal'],
];
const labels = { unlocated: 'Check copy and proof', copy: 'Creative copy', proof: 'Attachment', evidence: 'Evidence', missing: 'Omission', request: 'Reviewer request' };

function FindingRow({ row, item, after, followUp }) {
  const [, label, tone] = groups.find(([id]) => id === row.status);
  const original = item.versions.find(v => v.number === row.origin);
  const source = (version, location) => location === 'proof' ? 'Proof · ' + (version?.proof?.name || 'Check original') : labels[location];
  const isNew = row.status === 'new';
  return <article className="revision-row">
    <div className="revision-title"><Badge color={tone}>{isNew ? 'New' : label}</Badge><strong>{row.title}</strong>
      {row.rule && <small>Rule check</small>}</div>
    <div className="revision-evidence">
      {!isNew && <div><small>V{row.origin} · {source(original, row.source === 'copy' && !row.quote && original?.proof ? 'unlocated' : row.source)}</small>
        {row.quote && <blockquote>{row.quote}</blockquote>}
        {row.request ? <p><b>Requested change</b> {row.request}</p> : !row.quote && <p>{row.detail}</p>}</div>}
      <div><small>V{after.number} · {source(after, isNew ? row.source : row.currentQuote ? row.location : 'none') || 'Assessment'}</small>
        {(isNew ? row.quote : row.currentQuote) && <blockquote>{isNew ? row.quote : row.currentQuote}</blockquote>}
        <p>{row.reason}</p>{row.fix && <p><b>Suggested fix</b> {row.fix}</p>}</div>
    </div>
    {followUp && row.status !== 'resolved' && !aiAddressed(after,row.currentFinding) && <Button variant="secondary" glyph="chat" onClick={() => followUp(row)}>Request follow-up</Button>}
  </article>;
}

export function DecisionReminder({ version }) {
  if (version.number === 1) return null;
  const comparison = version.aiPreflight?.comparison;
  if (!comparison || comparison.state !== 'complete') return <p className="revision-warning">
    AI comparison incomplete. Verify earlier requests and the current evidence manually.</p>;
  const pending = comparison.rows.filter(r => r.status !== 'resolved' && !aiAddressed(version,r.currentFinding) && !version.dispositions?.[r.rule]).length;
  return pending ? <p className="revision-warning">{pending} {pending === 1 ? 'item needs' : 'items need'} review.
    Check the revision comparison and explain your decision below.</p> : null;
}

export default function RevisionReview({ item, before, after, followUp }) {
  const { workspace, api, busy } = useWorkspaceUi();
  const [filter, setFilter] = useState('');
  const [fresh, setFresh] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  if (!before || !after) return null;
  const saved = after.aiPreflight?.comparison;
  const result = fresh || (saved?.before === before.number && saved?.after === after.number ? saved : null);
  const canRun = workspace.role === 'compliance' && result?.state !== 'complete';
  const rows = result?.rows ?? [];
  const sorted = groups.flatMap(([id]) => rows.filter(r => r.status === id && (!filter || filter === id)));

  async function compare() {
    setLoading(true);
    setError('');
    try {
      const next = await api({ action: 'compare_revision', id: item.id, revision: item.revision,
        before: before.number, after: after.number });
      if (next?.before === before.number && next.after === after.number) {
        setFresh(next);
        setFilter('');
      }
    } catch (failure) { setError(failure.message); }
    finally { setLoading(false); }
  }
  return <section className="revision-panel panel" data-guide="comparison" aria-label="Revision comparison">
    <div className="panel-head revision-head"><h2><Icon name="compare" />Revision comparison</h2>
      <span>Version {before.number} → {after.number}</span></div>
    <div className="panel-body">
      {result && <>
        <div className="revision-totals" role="group" aria-label="Filter comparison findings">
          {groups.map(([id, label, tone]) => {
            const count = rows.filter(r => r.status === id).length;
            return <button type="button" className={'revision-filter ' + tone} key={id} disabled={!count}
              aria-pressed={filter === id} onClick={() => setFilter(filter === id ? '' : id)}>
              <b>{count}</b><span>{label}</span></button>;
          })}
        </div>
        {result.state === 'complete' && <small>{fresh ? 'Session only' : 'Saved with revision'} · {fresh?.model || after.aiPreflight.model} · {timestamp(fresh?.at || after.aiPreflight.at)}
          {result.checkedProof ? ' · Revised proof checked' : ' · Text only'} · Verify against the original before approval.</small>}
        {result.state === 'complete' && !result.priorAI && <p className="revision-warning">Earlier AI findings were unavailable. New issues are relative to the saved checks and requests.</p>}
        {filter && <button className="revision-reset" onClick={() => setFilter('')}>Show all findings</button>}
        <div aria-live="polite">{sorted.map((row,i) => <FindingRow key={row.key || 'new-' + i}
          row={row} item={item} after={after} followUp={followUp} />)}</div>
        {!rows.length && result.state === 'complete' && <p>No findings to reconcile. Confirm the evidence and placement before approval.</p>}
      </>}
      {result?.state !== 'complete' && <p className="revision-warning">{result ? 'AI comparison incomplete.' : 'No saved comparison for this pair.'} Review the prior request and both versions manually.</p>}
      {canRun && <div className="revision-recheck">
        <small>Send the earlier findings and change request, revised copy, evidence and any revised proof to OpenAI for a session-only comparison.</small>
        <Button variant="secondary" glyph="sparkle" disabled={busy || loading} onClick={compare}>{loading ? 'Comparing…' : 'Compare with AI'}</Button>
      </div>}
      {error && <p role="alert" className="form-error">{error}</p>}
    </div>
  </section>;
}
