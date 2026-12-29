import demoPdf from '../../../public/sample-affiliate.pdf';
import { useRef, useState } from 'react';
import { ActionRow, Back, Button, ReviewButton, Field, Intro, Panel, ProofField, useWorkspaceUi } from '../../ui.jsx';
import { fill, sampleCopy, sampleEvidence, sampleProof, textFields } from '../../shared.js';
import { Findings } from '../preflight/Preflight.jsx';

export default function Intake({ back, demo }) {
  const formRef = useRef(null);
  const [pdfExample, setPdfExample] = useState(false);
  const [affiliate, setAffiliate] = useState(true);
  const [findings, setFindings] = useState(null);
  const [error, setError] = useState('');
  const { mutate, preflight, workspace } = useWorkspaceUi();

  async function sample(pdf = false) {
    const date = new Date();
    date.setDate(date.getDate() + 7);
    const form = formRef.current;
    const input = form.elements.proofFile;
    setError('');
    if (input.files.length && !window.confirm('Replace the current draft and proof with the demo example?')) return;
    setPdfExample(false);
    input.value = '';
    fill(form, { title: pdf ? 'RateBridge display ad' : 'Personal loan landing page', launch: date.toISOString().slice(0, 10),
      product: 'Personal loan', channel: 'Affiliate',
      url: 'https://ratebridge.example/clearpath-personal-loan', copy: pdf ? sampleCopy.split('\n').slice(1).join('\n') : sampleCopy,
      evidence: pdf ? 'Demo offer brief PL-104. Applications are subject to underwriting. Decision times vary.' : sampleEvidence }, 'title');
    if (form.elements.partner) form.elements.partner.value = 'RateBridge';
    setAffiliate(true);
    setFindings(null);
    if (!pdf) return sampleProof(form, sampleCopy, 'ratebridge-draft-proof.png');
    try {
      const transfer = new DataTransfer();
      transfer.items.add(new File([demoPdf], 'ratebridge-display.pdf', { type: 'application/pdf' }));
      input.files = transfer.files;
      setPdfExample(true);
    } catch { setError('Could not load the demo proof. Please try again.'); }
  }

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = textFields(form);
    setError('');
    try {
      if (event.nativeEvent.submitter?.dataset.preview) {
        setFindings('Checking the draft…');
        const result = await preflight(input);
        const current = textFields(form);
        setFindings(Object.keys(input).every(key => input[key] === current[key]) ? result.findings : 'Draft changed. Run preflight again.');
      } else await mutate('submit', null, input, form);
    } catch (failure) {
      setFindings(null);
      setError(failure.message);
    }
  }

  return <><Back onClick={back}>My submissions</Back><Intro title="New submission" detail="Send the creative, launch details, and evidence needed for review.">
      <ReviewButton />
    {demo && workspace.me.products.includes('Personal loan') && <>
        <Button data-guide="sample" glyph="copy" variant="secondary" onClick={() => sample()}>Use sample creative</Button>
        <Button glyph="file" variant="secondary" onClick={() => sample(true)}>Use PDF example</Button>
      </>}</Intro>
    <form ref={formRef} className="form-stack" onSubmit={submit} onInput={e => { setFindings(null); if (e.target.name === 'proofFile') setPdfExample(false); }}>
      <Panel title="Submission details"><div className="fields">
        <Field label="Creative title" name="title" required /><Field label="Target launch date" name="launch" type="date" required />
        <Field label="Product" name="product" value={workspace.me.products[0]} options={workspace.me.products} />
        <Field label="Channel" name="channel" value="Affiliate" options={['Affiliate', 'Email', 'Web', 'Paid social']}
          onChange={event => setAffiliate(event.target.value === 'Affiliate')} />
        <div hidden={!affiliate}><Field label="Affiliate partner" name="partner" required={affiliate} disabled={!affiliate} limit={100} /></div>
        <Field label="Placement URL" name="url" type="url" required={affiliate} limit={400} />
      </div></Panel>
      <Panel title="Creative and evidence"><div className="fields stack">
        <Field label="Exact creative copy" name="copy" required rows={6} limit={5000} />
        <Field label="Offer terms or supporting evidence" name="evidence" required rows={3} limit={1800} />
        <ProofField label={demo ? 'Creative proof (optional)' : 'Creative file (optional)'} />
        {pdfExample && <small role="status">After submitting, open AI review and select Include proof to compare the PDF with this copy.</small>}
      </div><div id="draft-findings" aria-live="polite">{Array.isArray(findings)
        ? <><h3>Draft preflight findings</h3><Findings findings={findings} /></> : findings}</div>
        <ActionRow label="Submit for review" error={error}><Button type="submit" data-preview="true" glyph="shield" variant="secondary">Run preflight</Button></ActionRow>
      </Panel>
    </form></>;
}
