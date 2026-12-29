import RevisionReview from '../revision-comparison/RevisionReview.jsx';
import { useRef, useState } from 'react';
import { Back, Button, ReviewButton, useWorkspaceUi, Field, Intro, Panel, Proof, ProofField, Term } from '../../ui.jsx';
import { fill, latest, sampleProof, sampleRevision } from '../../shared.js';
import { RequestedChanges } from '../feedback/Feedback.jsx';
import { useDraftPreflight } from '../preflight/DraftPreflight.jsx';
import { Preflight } from '../preflight/Preflight.jsx';

export function Revise({ item, go, guided }) {
  const version = latest(item);
  const { submit, reset, controls } = useDraftPreflight(item);
  const { workspace } = useWorkspaceUi();
  const pdfExample = workspace.mode === 'demo' && version.proof?.name === 'ratebridge-display.pdf';
  const formSlot = useRef(null);
  async function sample() {
    const form = formSlot.current.querySelector('form');
    if (pdfExample) {
      if (form.elements.proofFile.files.length) return;
      fill(form, { note: 'Removed the approval guarantee and timing promise from the replacement artwork.' }, 'note');
      reset();
      await sampleProof(form, form.elements.copy.value, 'ratebridge-corrected.png');
      return;
    }
    fill(form, { copy: sampleRevision, note: 'Removed the monthly payment claim and kept the affiliate disclosure with the offer.' }, 'copy');
    await sampleProof(form, sampleRevision, 'ratebridge-revision-proof.png');
  }
  return <><Back onClick={() => go('detail', item.id)}>Submission</Back>
    <Intro title="Revise submission" detail={item.title}>
      <ReviewButton />
      {pdfExample && <Button data-guide="pdf-revision" glyph="file" variant="secondary" onClick={sample}>Use corrected proof</Button>}
      {guided && !pdfExample && <Button data-guide="sample" glyph="copy" variant="secondary" onClick={sample}>Use sample revision</Button>}</Intro>
    <div className="detail-grid"><Panel title={'Version ' + (version.number + 1)}><div ref={formSlot}>
      <form className="fields stack" data-command="revise" onSubmit={submit} onInput={reset}>
        <Field label="Revised creative copy" name="copy" value={version.copy} required rows={7} limit={5000} />
        <Field label="Supporting evidence" name="evidence" value={version.evidence} required rows={3} limit={1800} />
        {version.proof && <small>Previous proof · {version.proof.name}</small>}<ProofField previous={version.proof} />
        <Field label="Summary of changes" name="note" required rows={3} limit={900} />
        {controls}
      </form></div></Panel><RequestedChanges change={item.changes.at(-1)} /></div></>;
}
function Diff({ copy, other, style }) {
  const remaining = new Map();
  for (const line of other.split('\n')) remaining.set(line, (remaining.get(line) || 0) + 1);
  return copy.split('\n').map((line, index) => {
    const count = remaining.get(line) || 0;
    if (count) remaining.set(line, count - 1);
    const text = line || '\u00a0';
    return <div key={index} className={'diff-line ' + (count ? '' : style)}>{count ? text : style === 'removed' ? <del>{text}</del> : <ins>{text}</ins>}</div>;
  });
}
function Selector({ label, versions, value, onChange }) {
  return <label className="filter">{label}<select value={value} onChange={event => onChange(Number(event.target.value))}>
    {versions.map(({ number }) => <option key={number} value={number}>Version {number}</option>)}</select></label>;
}
export function Compare({ item, go }) {
  const [later, setLater] = useState(latest(item).number);
  const [earlier, setEarlier] = useState(later - 1);
  const after = item.versions.find(version => version.number === later);
  const before = item.versions.find(version => version.number === Math.min(earlier, later - 1));
  const change = item.changes.find(entry => entry.version === before.number);
  const evidenceChanged = before.evidence !== after.evidence;
  const proofChanged = before.proof?.id !== after.proof?.id;
  return <><Back onClick={() => go('detail', item.id)}>Submission</Back>
    <Intro kicker={item.reference + ' / VERSION HISTORY'} title="Compare versions" detail={item.title} />
    <div className="compare-controls"><Selector label="Earlier version" versions={item.versions.filter(version => version.number < later)} value={before.number} onChange={setEarlier} />
      <Selector label="Later version" versions={item.versions.slice(1)} value={later} onChange={setLater} /></div>
    <RevisionReview key={[item.revision,before.number,after.number].join(':')} item={item} before={before} after={after} />
    <div className="compare-grid"><Panel title={'Version ' + before.number}><Diff copy={before.copy} other={after.copy} style="removed" />
      {evidenceChanged && <dl className="facts"><Term label="Previous evidence">{before.evidence}</Term></dl>}{proofChanged && <Proof proof={before.proof} />}</Panel>
      <Panel title={'Version ' + after.number}><Diff copy={after.copy} other={before.copy} style="added" />
        <dl className="facts">{evidenceChanged && <Term label="Updated evidence">{after.evidence}</Term>}<Term label="Revision summary">{after.note}</Term></dl>
        {proofChanged && (after.proof ? <Proof proof={after.proof} /> : <p>The revision removes the prior proof.</p>)}</Panel></div>
    <div className="detail-grid spaced"><RequestedChanges change={change} /><Preflight version={after} /></div></>;
}
