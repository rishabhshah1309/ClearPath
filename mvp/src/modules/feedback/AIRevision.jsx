import AIDisposition from '../ai-dispositions/AIDisposition.jsx';
import { useState } from 'react';
import { Button, CommandForm, Field } from '../../ui.jsx';

export function Citation({ issue, proofName }) {
  return <div className="ai-citation">
    <small>{issue.source === 'proof' ? 'Attachment · ' + (proofName || 'Verify against original file') :
      issue.source === 'copy' ? (issue.quote ? 'Creative copy' : 'Verify source in original creative') : 'Missing information'}</small>
    <strong>{issue.title}</strong>
    {issue.quote && <blockquote>{issue.quote}</blockquote>}
  </div>;
}

export function AIRevision({ item, issues, ticket, cancel }) {
  const version = item.versions.at(-1);
  const note = issues.map(issue => issue.fix).join('\n\n');
  return <section className="ai-revision">
    <h3>Request a revision</h3>
    <p>Verify the cited wording and edit the instructions before sending to Marketing.</p>
    {issues.map(issue => <Citation key={issue.id} issue={issue} proofName={version.proof?.name} />)}
    <CommandForm item={item} action="request_changes" label="Send to marketing" glyph="chat">
      <input type="hidden" name="aiFindingIds" value={issues.map(f => f.id).join(',')} />
      {ticket && <input type="hidden" name="aiTicket" value={ticket} />}
      <Field label="Requested change" name="note" rows={5} limit={1600} required autoFocus value={note} />
      {note.length > 1600 && <small>Shorten the suggested instructions to 1,600 characters.</small>}
      <Button variant="bare" onClick={cancel}>Cancel request</Button>
    </CommandForm>
  </section>;
}

export function AIList({ report, item, actionable, ticket }) {
  const [selected, setSelected] = useState(null);
  if (!report.findings.length) return null;
  return <div className="ai-list">
    {report.findings.map((issue,i) => <section key={i} className="ai-issue">
      <Citation issue={issue} proofName={report.includedProof && item?.versions.at(-1)?.proof?.name} />
      <p>{issue.why}</p><b>Suggested fix</b><p>{issue.fix}</p>
      {issue.url && <a className="source" href={issue.url} target="_blank" rel="noopener noreferrer">{issue.label} ↗</a>}
      {item && !ticket && report === item.versions.at(-1).aiPreflight && <AIDisposition item={item} issue={issue} actionable={actionable} />}
      {actionable && !selected && <Button variant="secondary" glyph="chat" data-guide={ticket ? undefined : 'ai-change'}
        onClick={() => setSelected([issue])}>Request revision</Button>}
    </section>)}
    {actionable && !selected && report.findings.length > 1 && <Button variant="secondary" glyph="chat"
      onClick={() => setSelected(report.findings)}>Request all {report.findings.length} fixes</Button>}
    {actionable && selected && <AIRevision item={item} issues={selected} ticket={ticket} cancel={() => setSelected(null)} />}
  </div>;
}
