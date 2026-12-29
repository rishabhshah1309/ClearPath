import Audit from '../audit/Audit.jsx';
import {Lifecycle,DecisionHistory} from '../lifecycle/Lifecycle.jsx';
import RevisionReview, { DecisionReminder } from '../revision-comparison/RevisionReview.jsx';
import { Assignment } from '../assignment/Assignment.jsx';
import { useState } from 'react';
import { Back, Button, ReviewButton, CommandForm, Copy, Field, Icon, Intro, Notice, Panel, Proof, Refresh, Status, Term, useWorkspaceUi } from '../../ui.jsx';
import { activeHold, canVerify, day, download, isReviewWork, latest, openFindings, pendingSuggestions, openFollowup,
  reviewTarget, roleNames, caseStages, caseStage, statusInfo, timestamp } from '../../shared.js';
import { FeedbackForm, RequestedChanges } from '../feedback/Feedback.jsx';
import { Preflight } from '../preflight/Preflight.jsx';

function Record({ item, go }) {
  if (!item.decision && !item.closure) return null;
  function exportRecord() {
    const data = { schema: 'clearpath-review-record/v1', submission: item };
    const file = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    download(URL.createObjectURL(file), item.reference + '-review-record.json');
  }
  const expired=item.status==='expired';
  return <Panel title="Decision record">{item.closure ? <Notice><strong>{statusInfo[item.status][0]} · Version {item.closure.version}</strong>
    <p>{item.closure.rationale}</p><small>{item.closure.actor} · {timestamp(item.closure.at)}</small></Notice> :
    <Notice tone={expired?'warn':'clear'}><strong>{expired?'Approval expired · Pause distribution':'Version '+item.decision.version+' approved'}</strong>
    {item.decision.validThrough && <p>Valid through {item.decision.validThrough} Pacific time</p>}
    <p>{item.decision.rationale}</p><small>{item.decision.actor || 'Compliance'} · {timestamp(item.decision.at)}</small></Notice>}
    {activeHold(openFollowup(item)) && <p className="overdue">Affiliate placement on hold. Check the placement record before sharing this creative with the partner.</p>}
    <div className="form-actions"><Button data-guide="audit" glyph="download" variant="secondary" onClick={exportRecord}>Download record</Button>
      <Button variant="secondary" glyph="file" onClick={()=>window.print()}>Print summary</Button>
      {canVerify(item) && <Button data-guide="placement" glyph="link" variant="secondary" onClick={() => go('placement', item.id)}>Open placement record</Button>}</div></Panel>;
}
function Activity({ item }) {
  return <Panel title="Activity"><ol className="activity">{item.activity.slice().reverse().map((event, index) =>
    <li key={item.activity.length - index}><strong>{event.type} · v{event.version}</strong><span>{event.actor || roleNames[event.role]}{event.assignedTo && ' → ' + event.assignedTo} · {timestamp(event.at)}</span>
      {event.note && <span className="activity-note">{event.note}</span>}
      {event.disposition && <span className="activity-note">{event.disposition.note}</span>}</li>)}</ol></Panel>;
}
function ApproveForm({ item, version }) {
  const label = 'Approve version ' + version.number;
  return <Panel title={label}><CommandForm item={item} action="approve" label={label} glyph="check">
    <Field label="Approval valid through (optional, Pacific time)" type="date" min={item.launch} name="validThrough"/>
    <DecisionReminder version={version} />
    <Field label="Approval rationale" name="note" required rows={3} autoFocus />
    <label className="check-field"><input name="confirmed" type="checkbox" required />I reviewed version {version.number}, its evidence, {version.number>1 && 'the prior change requests, '}and its intended placement.</label>
  </CommandForm></Panel>;
}
export default function Submission({ item, role, go, handoff }) {
  const [form, setForm] = useState(null);
  const { workspace, mutate, flash } = useWorkspaceUi();
  const version = latest(item);
  const marketing = role === 'marketing';
  const me = workspace.me;
  const mine = !marketing && me.id === item.reviewer;
  const reviewing = mine && item.status === 'in_review';
  const open = openFindings(version);
  const pendingAI=pendingSuggestions(version);
  const placementCase = openFollowup(item);
  const next = !marketing && workspace.nextReview;
  const queue = marketing ? 'My submissions' : 'Review queue';

  function openForm(mode, finding) {
    setForm(current => current?.mode === mode && current.finding?.id === finding?.id ? null : { mode, finding });
  }
  function followUp(row) {
    const quote = row.status === 'new' ? row.quote : row.currentQuote;
    const location = row.status === 'new' ? row.source : row.location;
    const note = row.fix || row.request || ('Please address ' + row.title + '. ' + row.reason);
    const issue = version.aiPreflight?.findings.find(f => f.id === row.currentFinding);
    const finding = !issue && version.findings.find(f => f.id === row.rule);
    setForm({ mode: 'feedback', finding, followUp: { title: row.title, note, issue,
      quote: location === 'copy' ? quote : '' } });
  }
  async function run(action, data) {
    try { await mutate(action, item, data); } catch (failure) { flash(failure.message); }
  }

  return <>{(item.decision || item.closure) && <Audit item={item} />}<div className="review-nav"><Back onClick={() => go('queue')}>{queue}</Back>
    {next && next.id!==item.id && !form && <Button variant="bare" glyph="arrow" onClick={()=>go('detail', next.id)}>Next review · {next.reference}</Button>}</div>
    <Intro kicker={item.reference + ' / SUBMISSION'} title={item.title} detail={item.product + ' · ' + (item.partner || item.channel) + ' · Version ' + version.number}>
      <ReviewButton />
      {version.number > 1 && <Button data-guide="compare" glyph="compare" variant="secondary" onClick={() => go('compare', item.id)}>Compare versions</Button>}
      {(mine || (!marketing && !item.reviewer && !item.authors.includes(me.id))) && ['submitted', 'resubmitted'].includes(item.status) && <Button data-guide="claim" glyph="shield" onClick={() => run('claim')}>Start review</Button>}
      {reviewing && <><Button data-guide="request" glyph="chat" variant="secondary" onClick={() => openForm('feedback')}>Request changes</Button>
        {!open.length && !pendingAI.length && me.permissions.includes('approve') && <Button data-guide="approve" glyph="check" onClick={() => openForm('approve')}>Approve</Button>}</>}
      {marketing && item.status === 'changes_requested' && <Button data-guide="revise" glyph="arrow" onClick={() => go('revise', item.id)}>Revise submission</Button>}
    </Intro>
    <div className="meta-band"><Status item={item} /><span><Icon name="clock" /> Launch {day(item.launch)}</span>
      {isReviewWork(item) && <span>Review target · {day(reviewTarget(item))}</span>}<span>Next owner · {placementCase ? caseStages[caseStage(placementCase)][1] : statusInfo[item.status][2]}</span><Refresh variant="bare" /></div>
    {placementCase && <div className="case-banner"><div><strong>{activeHold(placementCase) ? 'Placement on hold' : 'Open placement discrepancy'}</strong>
      <p>{placementCase.reference} · {caseStages[caseStage(placementCase)][0]}</p></div>
      <Button onClick={()=>go('placement',item.id)} glyph="arrow">Review placement</Button></div>}
    <Assignment key={item.reviewer || 'none'} item={item} />
    {item.status==='expired' && <Notice>Approval expired on {item.decision.validThrough}. Pause distribution until a new decision is recorded.</Notice>}
    {reviewing && !me.permissions.includes('approve') && <Notice>Request changes or have a lead reassign this review for final approval.</Notice>}
    {version.number > 1 && <RevisionReview key={[item.id, version.number].join(':')} item={item} before={item.versions.at(-2)} after={version}
      followUp={reviewing ? followUp : undefined} />}
    {((marketing && item.status!=='changes_requested') || (!marketing && !isReviewWork(item))) && handoff}
    <div className="detail-grid"><div className="column">
      <Record item={item} go={go} />
      <Panel title="Submitted creative"><Copy>{version.copy}</Copy><dl className="facts"><Term label="Channel">{item.channel}</Term>
        <Term label="Intended placement">{item.url}</Term><Term label="Supporting evidence">{version.evidence}</Term>
        {version.note && <Term label="Revision summary">{version.note}</Term>}</dl><Proof proof={version.proof} /></Panel>
      {item.source && <Panel title="Source tracker"><dl className="facts">
        <Term label="Imported from">{item.source.filename} · {item.source.sheet} · row {item.source.row}</Term>
        <Term label="Imported by">{item.source.importedBy} · {timestamp(item.source.importedAt)}</Term>
        <Term label="Legacy ID">{item.source.legacyId}</Term>
        <Term label="Prior status (historical only)">{item.source.status}</Term>
        <Term label="Prior reviewer">{item.source.reviewer}</Term>
        <Term label="Decision date">{item.source.decisionDate}</Term>
        <Term label="Notes">{item.source.notes}</Term></dl></Panel>}
      <RequestedChanges change={item.changes.at(-1)} /><DecisionHistory item={item} />
      {((marketing && item.status==='changes_requested') || (!marketing && isReviewWork(item))) && handoff}
      <Lifecycle item={item} reviewing={reviewing} mine={mine} />
    </div><div className="column">
      {reviewing && form?.mode === 'approve' && !open.length && <ApproveForm item={item} version={version} />}
      {reviewing && form && <FeedbackForm key={form.mode + (form.finding?.id || form.followUp?.title || '')} item={item} {...form} />}
      {reviewing && (pendingAI.length>0 || open.length>0) && <Notice><strong>Approval paused</strong>
        <p>{[open.length ? open.length+' open rule '+(open.length===1?'check':'checks') : '',pendingAI.length ? pendingAI.length+' AI '+(pendingAI.length===1?'finding':'findings') : ''].filter(Boolean).join(' · ')}</p>
        <p>Check each flag against the proof. Record a decision or request a revision.</p></Notice>}
      <Preflight version={version} item={item} {...(reviewing ? {
        onResolve: finding => openForm('disposition', finding), onRequest: finding => openForm('feedback', finding),
        onReopen: finding => run('finding_disposition', { findingId: finding.id, outcome: 'reopen' }),
      } : {})} /><Activity item={item} />
    </div></div></>;
}
