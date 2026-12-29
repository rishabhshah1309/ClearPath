import { useState } from 'react';
import { Back, Button, CommandForm, Copy, Field, Icon, Intro, Notice, Panel, Proof, Refresh, Status, Term, useWorkspaceUi } from '../../ui.jsx';
import { activeHold, canVerify, day, download, isReviewWork, latest, openFindings, openFollowup,
  reviewTarget, roleNames, statusInfo, timestamp } from '../../shared.js';
import { FeedbackForm, RequestedChanges } from '../feedback/Feedback.jsx';
import { Preflight } from '../preflight/Preflight.jsx';

function Record({ item, go }) {
  if (!item.decision) return null;
  function exportRecord() {
    const data = { schema: 'clearpath-review-record/v1', submission: item };
    const file = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    download(URL.createObjectURL(file), item.reference + '-review-record.json');
  }
  return <Panel title="Approval record"><Notice tone="clear"><strong>Version {item.decision.version} approved</strong>
    <p>{item.decision.rationale}</p><small>Compliance · {timestamp(item.decision.at)}</small></Notice>
    {activeHold(openFollowup(item)) && <p className="overdue">Affiliate placement on hold. Check the placement record before sharing this creative with the partner.</p>}
    <div className="form-actions"><Button glyph="download" variant="secondary" onClick={exportRecord}>Download record</Button>
      {canVerify(item) && <Button glyph="link" variant="secondary" onClick={() => go('placement', item.id)}>Open placement record</Button>}</div></Panel>;
}
function Activity({ item }) {
  return <Panel title="Activity"><ol className="activity">{item.activity.slice().reverse().map((event, index) =>
    <li key={item.activity.length - index}><strong>{event.type} · v{event.version}</strong><span>{roleNames[event.role]} · {timestamp(event.at)}</span>
      {event.disposition && <span className="activity-note">{event.disposition.note}</span>}</li>)}</ol></Panel>;
}
function ApproveForm({ item, version }) {
  const label = 'Approve version ' + version.number;
  return <Panel title={label}><CommandForm item={item} action="approve" label={label} glyph="check">
    <Field label="Approval rationale" name="note" required rows={3} autoFocus />
    <label className="check-field"><input name="confirmed" type="checkbox" required />I reviewed version {version.number}, its evidence, and its intended placement.</label>
  </CommandForm></Panel>;
}
export default function Submission({ item, role, go, handoff }) {
  const [form, setForm] = useState(null);
  const { mutate, flash } = useWorkspaceUi();
  const version = latest(item);
  const marketing = role === 'marketing';
  const reviewing = !marketing && item.status === 'in_review';
  const open = openFindings(version);
  const queue = marketing ? 'My submissions' : 'Review queue';

  function openForm(mode, finding) {
    setForm(current => current?.mode === mode && current.finding?.id === finding?.id ? null : { mode, finding });
  }
  async function run(action, data) {
    try { await mutate(action, item, data); } catch (failure) { flash(failure.message); }
  }

  return <><Back onClick={() => go('queue')}>{queue}</Back>
    <Intro kicker={item.reference + ' / SUBMISSION'} title={item.title} detail={item.product + ' · ' + (item.partner || item.channel) + ' · Version ' + version.number}>
      {version.number > 1 && <Button glyph="compare" variant="secondary" onClick={() => go('compare', item.id)}>Compare versions</Button>}
      {!marketing && ['submitted', 'resubmitted'].includes(item.status) && <Button glyph="shield" onClick={() => run('claim')}>Start review</Button>}
      {reviewing && <><Button glyph="chat" variant="secondary" onClick={() => openForm('feedback')}>Request changes</Button>
        {!open.length && <Button glyph="check" onClick={() => openForm('approve')}>Approve</Button>}</>}
      {marketing && item.status === 'changes_requested' && <Button glyph="arrow" onClick={() => go('revise', item.id)}>Revise submission</Button>}
    </Intro>
    <div className="meta-band"><Status item={item} /><span><Icon name="clock" /> Launch {day(item.launch)}</span>
      {isReviewWork(item) && <span>Review target · {day(reviewTarget(item))}</span>}<span>Next owner · {statusInfo[item.status][2]}</span><Refresh variant="bare" /></div>
    {handoff}
    <div className="detail-grid"><div className="column">
      <Panel title="Submitted creative"><Copy>{version.copy}</Copy><dl className="facts"><Term label="Channel">{item.channel}</Term>
        <Term label="Intended placement">{item.url}</Term><Term label="Supporting evidence">{version.evidence}</Term>
        {version.note && <Term label="Revision summary">{version.note}</Term>}</dl><Proof proof={version.proof} /></Panel>
      <RequestedChanges change={item.changes.at(-1)} /><Record item={item} go={go} />
    </div><div className="column">
      {reviewing && form?.mode === 'approve' && !open.length && <ApproveForm item={item} version={version} />}
      {reviewing && form && <FeedbackForm key={form.mode + (form.finding?.id || '')} item={item} {...form} />}
      {reviewing && open.length > 0 && <Notice><strong>Approval paused</strong><p>Address the findings with evidence or request a revision from marketing.</p></Notice>}
      <Preflight version={version} {...(reviewing ? {
        onResolve: finding => openForm('disposition', finding), onRequest: finding => openForm('feedback', finding),
        onReopen: finding => run('finding_disposition', { findingId: finding.id, outcome: 'reopen' }),
      } : {})} /><Activity item={item} />
    </div></div></>;
}
