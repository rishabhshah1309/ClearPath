import { Badge, Button, Notice, Panel } from '../../ui.jsx';
import { highRisk, openFindings } from '../../shared.js';

export function Findings({ findings, dispositions = {}, onResolve, onRequest, onReopen }) {
  if (!findings.length) return <Notice tone="clear"><strong>No issues flagged by sample checks</strong><p>Review the creative, evidence, and intended placement before approval.</p></Notice>;
  return findings.map(finding => {
    const disposition = dispositions[finding.id];
    const label = disposition ? (disposition.outcome === 'verified' ? 'Verified with evidence' : 'Not applicable')
      : highRisk([finding]) ? 'High priority' : 'Needs review';
    return <Notice key={finding.id} tone={disposition ? 'clear' : 'warn'}>
      <Badge color={disposition ? 'teal' : 'amber'}>{label}</Badge><strong className="finding-title">{finding.title}</strong>
      {finding.excerpt && <blockquote>{finding.excerpt}</blockquote>}<p>{finding.guidance}</p>
      <a className="source" href={finding.source} target="_blank" rel="noopener noreferrer">{finding.label} ↗</a>
      {disposition && <p className="disposition-note">{disposition.note}</p>}
      {onResolve && <div className="form-actions">{disposition
        ? <Button variant="secondary" onClick={() => onReopen(finding)}>Reopen finding</Button>
        : <><Button data-guide="disposition" glyph="check" variant="secondary" onClick={() => onResolve(finding)}>Address finding</Button>
          <Button data-guide="finding-change" glyph="chat" variant="secondary" onClick={() => onRequest(finding)}>Request change</Button></>}
      </div>}
    </Notice>;
  });
}
export function Preflight({ version, ...actions }) {
  return <Panel title="Preflight findings"><p className="finding-count">{openFindings(version).length} open · {version.policyVersion || 'Earlier demo policy'}</p>
    <Findings findings={version.findings} dispositions={version.dispositions} {...actions} /></Panel>;
}
