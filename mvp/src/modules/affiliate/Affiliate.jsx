import { Handoff } from '../../WorkspaceAccess.jsx';
import { useRef, useState } from 'react';
import { Back, Badge, Button, CommandForm, Copy, Field, Icon, Intro, Notice, Panel, Proof,
  ProofField, Refresh, Term, useWorkspaceUi, Pages } from '../../ui.jsx';
import { activeHold, approvedVersion, canVerify, caseStage, caseStages, fill, openFollowup,
  sampleCopy, sampleProof, timestamp } from '../../shared.js';

export function Placements({ items, go, ...pager }) {
  const rows = items.filter(canVerify).sort((a, b) =>
    Number(activeHold(openFollowup(b))) - Number(activeHold(openFollowup(a))));
  return <><Intro title="Affiliate placements" detail="Track live checks, corrections, and placement holds."><Refresh /></Intro>
    <Panel title="Approved affiliate creative">{rows.length ? <div className="placement-list">{rows.map(item => {
      const active = openFollowup(item);
      const [label, color] = activeHold(active) ? ['On hold', 'rose'] : active ? ['Discrepancy open', 'amber']
        : item.placement?.observations.length ? ['Verified', 'teal'] : ['Awaiting check', 'blue'];
      return <div className="placement-row" key={item.id}><div><button className="record-link" type="button"
        onClick={() => go('placement', item.id)}>{item.title}<Icon name="arrow" /></button>
        <small>{item.reference} · {item.partner} · {item.status==='expired'?'Expired':'Approved'} v{item.decision.version}</small>
        {active && <small>{active.reference} · {caseStages[caseStage(active)].join(' · ')}</small>}</div>
        <Badge color={color}>{label}</Badge></div>;
    })}</div> : <p>Approved affiliate creative will appear here for verification.</p>}<Pages {...pager} /></Panel></>;
}
function Observations({ item }) {
  const observations = item.placement?.observations || [];
  return <Panel title="Placement check history">{observations.length ? observations.slice().reverse().map(entry => {
    const matches = entry.matchesCopy && entry.matchesPlacement;
    const verified = matches && entry.correctionMatches !== false;
    const label = entry.correctionId ? (verified ? 'Correction verified' : 'Correction returned')
      : matches ? 'Matched approved copy and placement' : 'Discrepancy recorded';
    const differences = [!entry.matchesCopy && 'Observed copy differs', !entry.matchesPlacement && 'Observed URL differs',
      entry.correctionMatches === false && 'Submitted correction differs'].filter(Boolean);
    return <details className="observation" key={entry.id}><summary><Badge color={verified ? 'teal' : 'amber'}>{label}</Badge>
      <small>{timestamp(entry.at)} · v{entry.approvedVersion}{entry.caseRef && ' · ' + entry.caseRef}</small></summary>
      <dl className="facts"><Term label="Observed URL">{entry.url}</Term><Term label="Differences">{differences.join(' · ') || 'None'}</Term>
        {entry.note && <Term label="Reviewer note">{entry.note}</Term>}</dl><Copy>{entry.copy}</Copy></details>;
  }) : <p>No placement checks recorded yet.</p>}</Panel>;
}
function Corrections({ record }) {
  if (!record?.corrections?.length) return null;
  return <Panel title="Marketing corrections">{record.corrections.slice().reverse().map((correction, index) =>
    <details className="observation" key={correction.id} open={index === 0}>
      <summary>Correction {record.corrections.length - index} <small>· {timestamp(correction.at)}</small></summary>
      <dl className="facts"><Term label="Corrected URL">{correction.url}</Term><Term label="Correction summary">{correction.note}</Term></dl>
      <Copy>{correction.copy}</Copy><Proof inline={false} proof={correction.proof} />
    </details>)}</Panel>;
}
function CaseFields({ record, correction }) {
  return <><input type="hidden" name="caseRef" value={record.reference} />
    {correction && <input type="hidden" name="correctionId" value={correction.id} />}</>;
}
function ObservationForm({ item, record, correction, guided }) {
  const slot = useRef(null);
  const verify = Boolean(correction);
  function sample(match) {
    fill(slot.current.querySelector('form'), { url: item.url, copy: match ? approvedVersion(item).copy : sampleCopy }, 'copy');
  }
  return <Panel title={verify ? 'Verify the marketing correction' : 'Compare observed placement'}>
    <p>{verify ? 'Enter the copy you observed at the affiliate URL. ClearPath compares it and Marketing’s correction with the approved version.'
      : 'Enter the copy observed at the partner URL. A mismatch opens a remediation case.'}</p>
    <div ref={slot}><CommandForm item={item} action={verify ? 'verify_correction' : 'observe_placement'}
      label={verify ? 'Verify correction' : 'Record placement check'} glyph="link">
      {verify && <CaseFields record={record} correction={correction} />}
      <Field label="Observed URL" name="url" value={item.url} required type="url" limit={400} />
      <Field label="Observed copy" name="copy" required rows={6} limit={5000} />
      <Field label={verify ? 'Verification rationale' : 'Reviewer note (optional)'} name="note" rows={2} limit={800} required={verify} />
      {guided && <div className="form-actions"><Button data-guide="sample-wrong" glyph="copy" variant="secondary" onClick={() => sample(false)}>Use sample live copy</Button>
        <Button data-guide="sample-match" glyph="copy" variant="secondary" onClick={() => sample(true)}>Use matching sample copy</Button></div>}
    </CommandForm></div></Panel>;
}
function CorrectionForm({ item, record, correction, guided }) {
  const slot = useRef(null);
  async function sample() {
    const form = slot.current.querySelector('form');
    const copy = approvedVersion(item).copy;
    fill(form, { url: item.url, copy, note: 'The affiliate restored the approved copy and removed the unapproved payment claim.' }, 'copy');
    await sampleProof(form, copy, 'ratebridge-corrected-placement.png');
  }
  return <Panel title="Submit a correction"><div ref={slot}><CommandForm item={item} action="submit_correction" label="Send correction for verification">
    <CaseFields record={record} />
    <Field label="Corrected URL" name="url" value={correction?.url || item.url} required type="url" limit={400} />
    <Field label="Corrected copy" name="copy" value={correction?.copy || ''} required rows={6} limit={5000} />
    <Field label="What changed" name="note" required rows={3} limit={800} />
    <ProofField label="Correction proof (optional)" />
    {guided && <Button data-guide="sample" glyph="copy" variant="secondary" onClick={sample}>Use sample correction</Button>}
  </CommandForm></div></Panel>;
}
function CaseActions({ item, record, role, guided }) {
  const [another, setAnother] = useState(false);
  const compliance = role === 'compliance';
  const { workspace: { me } } = useWorkspaceUi();
  if (compliance && item.reviewer !== me.id) return <Notice>Only the assigned reviewer can verify this placement. Open the submission to check assignment.</Notice>;
  if (compliance && record?.stage === 'ready_for_release' && !me.permissions.includes('release')) return <Notice>Reassign this review to a reviewer with hold release permission.</Notice>;
  if (!record || record.closedAt) return compliance ? <ObservationForm item={item} guided={guided} />
    : <Panel title="Placement checks"><p>Compliance records what the affiliate published here.</p></Panel>;
  const stage = caseStage(record);
  const correction = record.corrections?.at(-1);
  if (compliance && another) return <><ObservationForm item={item} guided={guided} />
    <Button variant="bare" glyph="back" onClick={() => setAnother(false)}>Back to remediation</Button></>;
  if (compliance && stage === 'awaiting_hold') return <Panel title="Apply placement hold">
    <p>Record why this affiliate placement should pause while Marketing works with the partner.</p>
    <CommandForm item={item} action="hold_placement" label="Place on hold" glyph="flag"><CaseFields record={record} />
      <Field label="Hold reason" name="note" rows={3} required limit={800} /></CommandForm></Panel>;
  if (!compliance && stage === 'awaiting_correction') return <CorrectionForm item={item} record={record} correction={correction} guided={guided} />;
  if (compliance && stage === 'awaiting_verification') return <ObservationForm item={item} record={record} correction={correction} guided={guided} />;
  if (compliance && stage === 'ready_for_release') return <Panel title="Release the placement hold">
    <p>The submitted correction and the observed placement match the approved version.</p>
    <CommandForm item={item} action="release_hold" label="Release placement hold" glyph="check"><CaseFields record={record} correction={correction} />
      <Field label="Release rationale" name="note" rows={3} required limit={800} /></CommandForm>
    {item.status!=='expired' && <Button variant="bare" glyph="link" onClick={() => setAnother(true)}>Record another observation</Button>}</Panel>;
  const nextAction = {
    awaiting_hold: 'Compliance will decide whether to place the affiliate placement on hold.',
    awaiting_correction: 'Marketing is coordinating the correction with the affiliate.',
    awaiting_verification: 'Compliance will compare the corrected placement with the approved version.',
    ready_for_release: 'Compliance verified the correction. The placement remains on hold until Compliance records the release.',
  };
  return <Panel title="Next action"><p>{nextAction[stage]}</p></Panel>;
}
function CaseSummary({ item, record }) {
  if (!record) return item.placement?.observations.length > 0
    ? <Notice tone="clear" className="placement-result"><strong>Affiliate placement verified</strong><p>The observed URL and copy match the approved version.</p></Notice> : null;
  const [state, owner] = caseStages[caseStage(record)];
  const held = activeHold(record);
  const previous = item.placement.observations.findLast(entry => entry.caseRef === record.reference && entry.correctionId);
  return <Notice tone={record.closedAt ? 'clear' : 'warn'} className={'placement-result' + (held ? ' hold-result' : '')}>
    <strong>{held ? 'Affiliate placement on hold' : record.closedAt
      ? record.hold?.releasedAt ? 'Placement hold released' : 'Remediation closed' : 'Affiliate placement differs'}</strong>
    <p>{record.reference} · {state}{!record.closedAt && ' · Next action: ' + owner}</p>
    {record.hold && <p>{held ? 'Hold reason · ' + record.hold.reason : 'Release rationale · ' + record.hold.releaseReason}</p>}
    {previous && caseStage(record) === 'awaiting_correction' && <p>Previous verification · {previous.note}</p>}
  </Notice>;
}
export function Placement({ item, role, go, guided }) {
  const { workspace, workspaceId, flash } = useWorkspaceUi();
  const approved = approvedVersion(item);
  const record = openFollowup(item) || item.placement?.followups.at(-1);
  const earlier = item.placement?.followups.filter(entry => entry.reference !== record?.reference) || [];
  return <><Back onClick={() => go('placements')}>Affiliate placements</Back>
    <Intro kicker={item.reference + ' / AFFILIATE VERIFICATION'} title="Verify affiliate placement" detail={item.title + ' · ' + item.partner}>
      <Button data-guide="submission" glyph="file" variant="secondary" onClick={() => go('detail', item.id)}>Open submission</Button><Refresh /></Intro>
    {item.status==='expired' && <Notice>Approval expired. Complete the open case and keep distribution paused until a fresh approval.</Notice>}
    <CaseSummary item={item} record={record} />
    {record && !record.closedAt && record.owner !== role && <Handoff placement mode={workspace.mode} role={role}
      workspaceId={workspaceId} recordId={item.id} flash={flash} />}
    <div className="detail-grid"><div className="column"><Panel title={'Approved version ' + approved.number}>
      <Copy>{approved.copy}</Copy><dl className="facts"><Term label="Approved URL">{item.url}</Term></dl></Panel>
      <Corrections record={record} /><Observations item={item} />
      {earlier.length > 0 && <Panel title="Earlier remediation cases">{earlier.slice().reverse().map(entry =>
        <div key={entry.reference}><strong>{entry.reference}</strong><p>Closed {timestamp(entry.closedAt)}
          {entry.hold?.releaseReason && ' · ' + entry.hold.releaseReason}</p></div>)}</Panel>}
    </div><div className="column"><CaseActions key={item.revision} item={item} record={record} role={role} guided={guided} /></div></div></>;
}
