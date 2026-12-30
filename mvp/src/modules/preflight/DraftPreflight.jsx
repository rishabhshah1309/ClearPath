import { useRef, useState } from 'react';
import { ActionRow, Button, Icon, useWorkspaceUi } from '../../ui.jsx';
import { latest, textFields } from '../../shared.js';
import { Findings, AIReport } from './Preflight.jsx';

// Run the same checks for explicit previews and direct submissions. A matching preview
// is reusable, even if the reviewer edits only the revision summary.
export function useDraftPreflight(item = null) {
  const { mutate, preflight } = useWorkspaceUi();
  const [report, setReport] = useState(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const active = useRef(false);
  const cached = useRef(null);
  const [rulesOnly, setRulesOnly] = useState(false);
  function reset(event) {
    if (event?.target?.name === 'note') return;
    cached.current = null;
    setReport(null);
    setError('');
  }
  function capture(form) {
    const input = textFields(form);
    input.rulesOnly = form.elements.rulesOnly.checked;
    if (item) Object.assign(input, { id: item.id, version: latest(item).number, revision: item.revision,
      keepProof: Boolean(form.elements.keepProof?.checked) });
    const { note, ...source } = input;
    return { input, key: JSON.stringify(source), file: form.elements.proofFile.files[0] };
  }
  async function submit(event) {
    event.preventDefault();
    if (active.current) return;
    active.current = true;
    const form = event.currentTarget;
    const preview = event.nativeEvent.submitter?.dataset.preview;
    const draft = capture(form);
    setError('');
    try {
      let result = cached.current?.result;
      if (preview || !result || cached.current.key !== draft.key || cached.current.file !== draft.file) {
        reset();
        setChecking(true);
        result = await preflight(draft.input, form);
        if (!form.isConnected || !result) return;
        const current = capture(form);
        if (current.key !== draft.key || current.file !== draft.file) throw new Error('Draft changed during preflight. Check the updated version again.');
        cached.current = { ...draft, result };
        setReport(result);
      }
      if (!preview) {
        const { input } = capture(form);
        input.policyVersion = result.policyVersion;
        if (result.preflightId) input.preflightId = result.preflightId;
        await mutate(item ? 'revise' : 'submit', item, input, form);
      }
    } catch (failure) {
      if (failure.status === 409) reset();
      setError(failure.message);
    } finally {
      setChecking(false);
      active.current = false;
    }
  }
  const controls = <>
    <div className="draft-scope">
      <label className="check-field"><input type="checkbox" name="rulesOnly" checked={rulesOnly} onChange={e => {
        reset(); setRulesOnly(e.target.checked);
      }} />Use rule checks only</label>
      <small>{rulesOnly ? 'AI is off. Compliance will need to check attachments manually.' :
        'Preflight and submission send copy, evidence, any selected or retained file and prior findings and change requests for revisions to OpenAI. Remove personal data and credentials first.'}</small>
    </div>
    <div id="draft-findings" aria-live="polite">
      {checking && !report && <p className="ai-checking" role="status"><Icon name="sparkle" />
        {rulesOnly ? 'Running rule checks…' : 'Checking claims, evidence and any attached proof…'}</p>}
      {report && <><h3>Draft preflight findings</h3><small>Policy {report.policyVersion}</small>
        <Findings findings={report.findings} />
        <AIReport report={report.aiPreflight} />
      </>}
    </div>
    <ActionRow label={item ? 'Resubmit version ' + (latest(item).number + 1) : 'Submit for review'} error={error}>
      <Button type="submit" data-preview="true" glyph="shield" variant="secondary">Run preflight</Button>
    </ActionRow>
  </>;
  return { submit, reset, controls, setError };
}
