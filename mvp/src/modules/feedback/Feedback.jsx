import { Citation } from './AIRevision.jsx';
import { CommandForm, Field, Panel } from '../../ui.jsx';
import { latest, timestamp } from '../../shared.js';

export function RequestedChanges({ change }) {
  if (!change) return null;
  return <Panel title="Requested changes"><p>{change.note}</p>{change.quote && <blockquote>{change.quote}</blockquote>}
    {change.aiFindings && <div className="ai-feedback"><small>Selected by Compliance · AI {change.aiOrigin === 'assistant' ? 'review' : 'preflight'}</small>
      {change.aiFindings.map(issue => <div key={issue.id}>
        <Citation issue={issue} proofName={change.proofName} />
        <p>{issue.why}</p>
        {issue.url && <a className="source" href={issue.url} target="_blank" rel="noopener noreferrer">{issue.label} ↗</a>}
      </div>)}</div>}
    <small>{change.requestedBy || 'Compliance'} · Version {change.version} · {timestamp(change.at)}</small></Panel>;
}

export function FeedbackForm({ item, mode, finding, followUp }) {
  if (mode === 'disposition' && finding) return <Panel title={'Address ' + finding.title}>
    <CommandForm action="finding_disposition" item={item} label="Save finding disposition" glyph="check">
      <input type="hidden" name="findingId" value={finding.id} />
      <label>Disposition<select name="outcome"><option value="verified">Verified with evidence</option><option value="not_applicable">Not applicable</option></select></label>
      <Field label="Evidence or rationale" name="note" required rows={4} limit={900} autoFocus />
    </CommandForm></Panel>;
  if (mode !== 'feedback') return null;
  const quote = followUp ? followUp.quote : finding?.excerpt || latest(item).findings[0]?.excerpt || '';
  return <Panel title="Request changes"><CommandForm action="request_changes" item={item} label="Send to marketing" glyph="chat">
    {finding && <><p>Finding · {finding.title}</p><input type="hidden" name="findingId" value={finding.id} /></>}
    {followUp && <p>Revision follow-up · {followUp.title}</p>}
    {followUp?.issue ? <>
      <Citation issue={followUp.issue} proofName={latest(item).proof?.name} />
      <input type="hidden" name="aiFindingIds" value={followUp.issue.id} />
    </> : <Field label="Copy excerpt (optional)" name="quote" value={quote?.slice(0, 320)} limit={320} />}
    <Field label="Requested change" name="note" value={followUp?.note} required rows={4} autoFocus />
  </CommandForm></Panel>;
}
