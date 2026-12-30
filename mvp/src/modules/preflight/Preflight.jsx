import { AIList } from '../feedback/AIRevision.jsx';
import { Badge, Button, Icon, Notice, Panel } from '../../ui.jsx';
import { highRisk, openFindings, timestamp } from '../../shared.js';

export function Findings({ findings, dispositions = {}, onResolve, onRequest, onReopen }) {
  if (!findings.length) return <Notice tone="clear"><strong>No rule matches</strong><p>Check the evidence, attachments and placement before approval.</p></Notice>;
  return findings.map(finding => {
    const disposition = dispositions[finding.id];
    const label = disposition ? (disposition.outcome === 'verified' ? 'Verified with evidence' : 'Not applicable')
      : highRisk([finding]) ? 'High priority' : 'Needs review';
    return <Notice key={finding.id} tone={disposition ? 'clear' : 'warn'}>
      <Badge color={disposition ? 'teal' : 'amber'}>{label}</Badge><strong className="finding-title">{finding.title}</strong>
      {finding.excerpt && <blockquote>{finding.excerpt}</blockquote>}<p>{finding.guidance}</p>
      {finding.source ? <a className="source" href={finding.source} target="_blank" rel="noopener noreferrer">{finding.label} ↗</a> : <small>{finding.label}</small>}
      {disposition && <p className="disposition-note">{disposition.note}</p>}
      {onResolve && <div className="form-actions">{disposition
        ? <Button variant="secondary" onClick={() => onReopen(finding)}>Reopen finding</Button>
        : <><Button data-guide="disposition" glyph="check" variant="secondary" onClick={() => onResolve(finding)}>Address finding</Button>
          <Button data-guide="finding-change" glyph="chat" variant="secondary" onClick={() => onRequest(finding)}>Request change</Button></>}
      </div>}
    </Notice>;
  });
}
export function AIReport({ report, item, actionable }) {
  if (!report || report.state === 'skipped') return <p className="ai-incomplete">AI preflight was not run. Check the creative and any proof manually.</p>;
  if (report.state === 'unavailable') return <Notice><strong>AI preflight incomplete</strong><p>{report.message}</p>
    <p>Review the attachment manually or run preflight again. Rule checks are still available.</p></Notice>;
  const count = report.findings.length;
  return <section className="ai-report">
    <div className="ai-summary"><Icon name="sparkle" /><strong>AI preflight</strong>
      <Badge color={count ? 'amber' : 'teal'}>{count ? count + (count === 1 ? ' suggestion' : ' suggestions') : 'No suggestions'}</Badge></div>
    <small>{report.includedProof ? 'Copy + attachment' : 'Copy only'} · {report.model} · {timestamp(report.at)}</small>
    <p>{report.summarySource==='findings' ? report.summary : 'Verify the results against the original creative and evidence.'}</p>
    <AIList report={report} item={item} actionable={actionable} />
  </section>;
}

export function Preflight({ version, item, ...actions }) {
  return <Panel title="Preflight findings"><p className="finding-count">{openFindings(version).length} open rule checks · {version.policyVersion || 'Earlier demo policy'}</p>
    <Findings findings={version.findings} dispositions={version.dispositions} {...actions} />
    <AIReport report={version.aiPreflight} item={item} actionable={Boolean(item && actions.onRequest)} /></Panel>;
}
