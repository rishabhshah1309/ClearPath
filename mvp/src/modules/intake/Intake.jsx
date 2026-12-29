import demoPdf from '../../../public/sample-affiliate.pdf';
import { useRef, useState } from 'react';
import { Back, Button, ReviewButton, Field, Intro, Panel, ProofField, useWorkspaceUi } from '../../ui.jsx';
import { fill, sampleCopy, sampleEvidence, sampleProof } from '../../shared.js';
import { useDraftPreflight } from '../preflight/DraftPreflight.jsx';

export default function Intake({ back, demo }) {
  const formRef = useRef(null);
  const [pdfExample, setPdfExample] = useState(false);
  const [affiliate, setAffiliate] = useState(true);
  const { submit, reset, controls, setError } = useDraftPreflight();
  const { workspace } = useWorkspaceUi();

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
    reset();
    if (!pdf) return sampleProof(form, sampleCopy, 'ratebridge-draft-proof.png');
    try {
      const transfer = new DataTransfer();
      transfer.items.add(new File([demoPdf], 'ratebridge-display.pdf', { type: 'application/pdf' }));
      input.files = transfer.files;
      setPdfExample(true);
    } catch { setError('Could not load the demo proof. Please try again.'); }
  }

  return <><Back onClick={back}>My submissions</Back><Intro title="New submission" detail="Send the creative, launch details, and evidence needed for review.">
      <ReviewButton />
    {demo && workspace.me.products.includes('Personal loan') && <>
        <Button data-guide="sample" glyph="copy" variant="secondary" onClick={() => sample()}>Use sample creative</Button>
        <Button glyph="file" variant="secondary" onClick={() => sample(true)}>Use PDF example</Button>
      </>}</Intro>
    <form ref={formRef} className="form-stack" onSubmit={submit} onInput={e => { reset(); if (e.target.name === 'proofFile') setPdfExample(false); }}>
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
        {pdfExample && <small role="status">Run preflight to compare the PDF claim with the copy and evidence.</small>}
      </div>{controls}
      </Panel>
    </form></>;
}
