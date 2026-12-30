import { canVerify, latest, openFindings, openFollowup, caseStage } from '../../shared.js';

// Targets are author-defined UI landmarks. Never put page content in a selector.
export const mark = key => '[data-guide="' + key + '"]';
const step = (target, title, body, advance = false) => ({ target, title, body, advance });
const task = (name, ...list) => ({ name, steps: list.filter(Boolean) });
const link = (id, title, body, advance) => step(mark(id), title, body, advance);
const submit = (title, body) => step('form[data-command] button[type=submit]:last-child', title, body);
const note = (title, body) => step('textarea[name=note]', title, body);
const back = step('button.back', 'Return to the submission', 'Choose Submission to continue with this version.');
const assignment = step('.assignment', 'Check the reviewer', 'The owner must cover this product and be independent of its authors. A lead with reassignment permission can change the owner here.');
const evidence = step('.detail-grid .copy', 'Read the submitted copy', 'Compare the exact claims with the supporting offer evidence, proof and intended placement.');
const review = link('claim', 'Start the review', 'Choose Start review to take responsibility for this version. The review tools appear once it is saved.');
const findings = step('.finding-count', 'Inspect preflight findings', 'Read each flag and its source. Check the actual offer and placement, even if no automated check fired.');
const comparison = link('comparison', 'Check what changed', 'Review the original findings against the revision. Inspect outstanding and new issues, then confirm any items that need verification.');
const audit = link('audit', 'Save the decision record', 'Download the JSON record for the approved version, rationale, findings, activity and placement history.');
const placement = link('placement', 'Open the placement record', 'Follow the approved creative to its affiliate page. A placement hold is tracked separately from the creative approval.');
const overview = step('.queue-tools', 'Find work in the queue', 'Search by title, file or legacy ID. Filter by status or reviewer, then open a creative by its title.');
const newDraft = link('intake', 'Start a submission', 'Choose New submission. You’ll collect the offer, exact creative and evidence before sending it to Compliance.');
const handoff = (role, demo) => {
  const other = role === 'marketing' ? 'Compliance' : 'Marketing';
  return link('handoff', 'Continue in ' + other, demo
    ? 'Choose Open in ' + other + ' to switch roles on this same record. The guide follows you in this tab.'
    : 'Use Copy review link for your teammate. Open in ' + other + ' requires separate access to that role.');
};

function placementGuide({ item, workspace, guided, ui }) {
  const { me, role } = workspace;
  const record = openFollowup(item);
  const stage = record && caseStage(record);
  const observed = item.placement?.observations.length;
  const result = step('.placement-result', 'Check the placement status', 'An approval and a placement hold are separate decisions. A correction must be independently verified before release.');
  const returnTo = link('submission', 'Open the submission', 'Review assignment and decisions on the original submission.');
  if (!record && observed) {
    const released = item.placement.followups.at(-1)?.hold?.releasedAt;
    return task('Placement verified', step('.placement-result', released ? 'Placement hold released' : 'Check complete',
      (released ? 'Compliance verified the correction and released the hold. ' : 'The placement matched. ') +
      'Choose Open submission to download the audit record.'), returnTo);
  }
  if (record && record.owner !== role) return task('Pass the case on', result, handoff(role, workspace.mode === 'demo'));
  if (role === 'marketing' && stage === 'awaiting_correction') return task('Correct the placement',
    guided && link('sample', 'Load corrected copy', 'Choose Use sample correction to restore the approved copy and add a sample proof.', true),
    step('textarea[name=copy]', 'Confirm the correction', 'Check the corrected URL and copy against the approved version. Explain what the partner changed and attach proof if available.'),
    submit('Send for verification', 'Submit the correction to Compliance. Distribution stays on hold until verification and release.'));
  if (role === 'marketing') return task('Affiliate monitoring', step('.detail-grid .copy', 'Review the approved version', 'Compliance needs to record the first placement check. Marketing can respond once a hold is applied.'), returnTo);
  if (item.reviewer !== me.id) return task('Assigned reviewer needed', returnTo);
  if (stage === 'awaiting_hold') return task('Place a hold', result,
    note('Explain the discrepancy', 'Describe what differs and why distribution should pause.' + (guided ? ' The sample page still claims a monthly payment.' : '')),
    submit('Record the hold', 'Choose Place on hold. Marketing must coordinate the actual pause with the affiliate.'));
  if (stage === 'ready_for_release' && !me.permissions.includes('release')) return task('Release permission required',
    step('.placement-result', 'Keep distribution paused', 'A lead must assign a reviewer with hold release permission. The correction has been verified.'), returnTo);
  if (stage === 'ready_for_release' && ui.command !== 'observe_placement') return task('Release the hold', result,
    note('Explain the release', 'Document which correction you verified and why the placement can resume.'),
      submit('Release the placement', 'Release only after verification. This closes the case in ClearPath. Coordinate the relaunch with the affiliate.'));
  const verify = stage === 'awaiting_verification' && ui.command !== 'observe_placement';
  return task(verify ? 'Verify the correction' : 'Check the affiliate',
    guided && (verify ? link('sample-match', 'Simulate a corrected page', 'Choose Use matching sample copy to simulate an independent recheck of the corrected page.', true)
      : link('sample-wrong', 'Simulate a discrepancy', 'Choose Use sample live copy. This simulates a partner still using the old payment claim.', true)),
    step('textarea[name=copy]', 'Check the observed copy', 'Enter what you independently observed on the published page. Confirm the URL. ClearPath compares both against the approved version.'),
    verify && note('Record your evidence', 'Explain how you checked the live page and whether the corrected text and URL match.'),
    submit(verify ? 'Verify the correction' : 'Record the check', verify ? 'A mismatch goes back to Marketing. A match still needs a separate hold release.' : 'Save your observation. A mismatch opens a remediation case.'));
}

// Progress reflects the case state, independent of browsing the step list.
export function practiceProgress({ practice, screen, item, ui, workspace }) {
  if (!practice || !workspace || ['rules', 'team', 'imports', 'placements', 'notifications', 'analytics'].includes(screen)) return '';
  if (!item && screen === 'queue' && workspace.total) return 'Practice · Open your campaign';
  let stage = ui.scanned ? 2 : 1;
  if (item) {
    if (item.decision) {
      if (openFollowup(item)) stage = 7;
      else if (canVerify(item) && !item.placement?.observations.length) stage = 6;
      else return 'Practice complete';
    } else if (item.status === 'changes_requested') stage = 4;
    else stage = latest(item).number > 1 ? 5 : 3;
  }
  return 'Practice · Stage ' + stage + ' of 7';
}

export function plan(ctx) {
  const { workspace: ws, mode, screen, item, ui, practice, guided } = ctx;
  const demo = mode === 'demo';
  if (!ws) {
    if (ctx.access) return task('Workspace access', step('[name=invitation]', 'Use your personal link', 'Paste the private access link issued by your lead for this role. A shared review address alone does not grant access.'));
    if (ctx.linksReady && ui.links) return task('Choose a session',
      link('marketing', 'Start as Marketing', 'Open Marketing to submit a creative or import an existing tracker. Keep each personal access link private.'),
      link('compliance', 'Review as Compliance', 'Open Compliance for the review queue, decisions, team settings and placement verification.'));
    if (!mode) return task('Getting started', link('tour', 'Try both roles', 'Choose Start walkthrough to submit a fictional campaign, or Explore review queue to begin in Compliance.'),
      step('.role-grid', 'Choose a workspace', 'The demo expires after seven days. Live workspaces retain submitted files, reviews and decisions.'));
    return demo ? task('Practice the workflow', link('practice', 'Start the walkthrough', 'Create a fresh demo and follow one affiliate campaign through Marketing and Compliance.'))
      : task('Set up a live workspace', step('[name=name]', 'Name the team', 'Choose a recognizable workspace name.'),
        step('[name=marketer]', 'Identify the two leads', 'Use distinct names. The Compliance lead manages access and routing.'),
        step('.workspace-name button[type=submit]', 'Create and save access', 'Keep the two private links separate. Give each link only to its designated owner.'));
  }
  const { me, role } = ws;
  const marketing = role === 'marketing';
  const pass = handoff(role, demo);
  if (screen === 'queue') return task(marketing ? 'Marketing queue' : 'Review queue',
    practice && marketing && !ws.total && newDraft,
    ui.guidedCase && link('case', 'Open the guided case', 'Follow the personal loan placement and investigate its payment claim.'),
    overview, ws.submissions.length > 0 && step('.record-link', 'Open a submission', 'Select a title to see its evidence, findings, owner and activity.'),
    marketing && !(practice && !ws.total) && newDraft,
    me.permissions.includes('import') && link('imports', 'Import a tracker', 'Bring in previous Excel or CSV reviews. You can validate them before committing any rows.'),
    me.permissions.includes('manage') && link('team', 'Manage the team', 'Set product access, decision rights and reviewer availability.'));
  if (screen === 'rules') return ui.editor ? task('Edit a rule',
    step('.rule-editor', 'Define the check', 'Pick a condition and its scope. Enter literal phrases on separate lines and describe what a reviewer should do.'),
    link('test-rule', 'Test a draft', 'Use a saved submission or paste representative copy. Check the draft result against the published rule.'),
    link('publish-rule', 'Publish the tested draft', 'Record why you are changing the rule. Published checks apply to future submissions, imports and revisions.'))
    : task('Manage rules', link('create-rule','Create a rule','Define a phrase or disclosure check for a product, channel or affiliate.'),
      step('.rule-tools','Review changes','Find a rule, resume a draft or open History to see previous publications.'));
  if (screen === 'analytics') return task('Review analytics', step('.op-cards','Compare outcomes','Change the reporting period to compare decisions, approval speed and first-pass rates.'), step('.op-grid','Locate bottlenecks','Compare current workload with reviews waiting for edits.'));
  if (screen === 'notifications') return task('Notifications', step('.panel','Review your inbox','Filter for escalations, open a submission or mark updates as read.'));
  if (screen === 'imports') return task('Import reviews',
    !ui.mapped && demo && link('workbook', 'Try a sample tracker', 'Load a workbook with valid, incomplete and duplicate rows. Nothing is saved yet.'),
    !ui.mapped && step('input[type=file]', 'Select a tracker', 'Use an XLSX or UTF-8 CSV with up to 250 rows and 2 MB. Use values instead of formulas.'),
    ui.mapped && step('.map-grid', 'Match each column', 'Check the sheet and header row. Map required fields once each, then update the preview if you made changes.'),
    ui.mapped && !ui.preview && link('preview', 'Update the preview', 'Apply your column mapping and check validation errors.'),
    ui.preview && step('.selection-bar', 'Review exceptions', 'Select valid rows. Fix missing evidence in the source tracker and skip duplicate IDs.'),
    ui.preview && link('commit', 'Import selected reviews', 'The selected rows enter the queue for fresh review. Prior approvals remain historical evidence.'));
  if (screen === 'team') return ui.editor ? task('Configure access',
    step('[name=name]', 'Identify the member', 'Choose a unique name and either Marketing or Compliance. Changing roles invalidates the old link.'),
    step('fieldset:first-of-type', 'Limit product access', 'Choose which product lines this person may see, including creative attachments.'),
    step('fieldset:last-of-type', 'Choose permissions', 'Grant only the actions needed. Availability controls automatic assignment. Team management is a privileged permission.'),
    step('form button[type=submit]', 'Review before saving', 'Confirm the access changes yourself. If a new link is issued, share it privately.'))
    : task('Team & access', ui.invite && step('.invite', 'Check the access notice', 'Keep personal credentials private. Review any pending access change carefully.'),
      link('member', 'Add a member', 'Choose Add member to set a role and product scope.'),
      step('.member-line', 'Inspect existing access', 'Edit permissions, replace a link or revoke access. Revocation also clears affected assignments.'));
  if (screen === 'intake') return task('Submit creative',
    !ui.scanned && demo && me.products.includes('Personal loan') && link('sample', 'Use sample creative', 'Load a fictional affiliate ad, offer brief and proof image. The monthly payment is intentionally unsupported.', true),
    !ui.scanned && step('[name=title]', 'Check the campaign details', 'Confirm product, channel and launch date. Affiliate ads need a partner name and placement URL.'),
    !ui.scanned && step('[name=copy]', 'Review the copy and evidence', 'Use the exact consumer-facing text. Attach a proof if available and cite the underlying offer terms.'),
    !ui.scanned && step('[data-preview]', 'Run preflight', 'Check the text and attachment against the evidence. Rule checks and AI suggestions appear separately.'),
    ui.scanned && step('#draft-findings', 'Inspect the results', demo ? 'Check the flagged wording against its evidence. In the practice case, leave the payment claim for Compliance to review.' : 'Review any flagged wording and its evidence. You can edit and run the checks again.'),
    step('.form-end button[type=submit]:last-child', 'Submit for review', 'Once ready, choose Submit for review to save this version and route it to Compliance.'));
  if (screen === 'placements') return task('Affiliate placements', step(ui.row ? '.placement-row .record-link' : '.panel',
    ui.row ? 'Inspect a placement' : 'Awaiting an approval', 'Only approved affiliate submissions appear here. Open a placement to check the live copy, holds and corrections.'));
  if (!item) return task('Loading review', step('#main', 'Opening the record', 'The guide will update when the review is available.'));
  if (screen === 'placement') return placementGuide(ctx);
  if (screen === 'revise') return task('Respond to feedback',
    demo && latest(item).proof?.name === 'ratebridge-display.pdf' ? link('pdf-revision', 'Replace the proof', 'Choose Use corrected proof and verify the replacement artwork before resubmitting.', true) : guided && link('sample', 'Use the sample revision', 'Load the corrected text and updated proof. Check how the payment claim was removed.', true),
    step('[name=copy]', 'Check the revised copy', 'Address the requested change and confirm current evidence. Retain a previous proof only when it is still accurate.'),
    note('Summarize the changes', 'Explain exactly what changed so the reviewer can check it quickly.'),
    submit('Resubmit the new version', 'Preflight checks the updated copy and selected proof again. The earlier version is preserved.'));
  if (screen === 'compare') return task('Compare versions', comparison, marketing && item.status==='resubmitted' && pass, step('.compare-grid', 'Compare both versions', 'Inspect removed and added text, evidence and proof changes. Use the selectors above to compare other versions.'), back);
  const version = latest(item);
  const open = openFindings(version);
  const checkRevision = version.number > 1 && comparison;
  const mine = me.id === item.reviewer;
  if (item.closure || item.status==='expired') return task('Closed review', step('.activity','Check the decision','Review the reason and history. The assigned approver can reopen the review after outstanding placement cases close.'),audit);
  if (item.decision) {
    const record = openFollowup(item);
    if (record && record.owner !== role) return task('Placement handoff', pass, placement);
    if (record) return task('Resolve the placement', placement, audit);
    if (item.placement?.observations.length || !canVerify(item)) return task('Decision recorded', audit, step('.activity', 'Verify the history', 'Check who acted on each version. You can finish the guide or review another submission.'), canVerify(item) && placement);
    return task('Approved affiliate creative', marketing ? pass : placement, audit);
  }
  if (item.status === 'changes_requested') return task('Changes requested',
    marketing ? link('revise', 'Revise the submission', 'Read the requested change and cited excerpt, then choose Revise submission.') : pass, findings);
  if (marketing) return task('Compliance review', pass, assignment, findings);
  if (!mine && (item.reviewer || item.authors.includes(me.id) || item.status === 'in_review')) return task('Reviewer assignment', assignment, evidence);
  if (item.status !== 'in_review') return task('Begin review', review, checkRevision, evidence, findings,
    version.number > 1 && link('compare', 'Compare revisions', 'Inspect additions, removals and supporting evidence before deciding.'));
  if (ui.command === 'request_changes') return task('Request changes',
    note('Describe the fix', guided ? 'Ask Marketing to remove the unsupported monthly payment or substantiate it with the complete offer terms.' : 'Identify the problem and the concrete change or evidence you need.'),
    submit('Send the request', 'Send to Marketing to preserve the cited version and route the next action back to the author.'));
  if (ui.command === 'ai_disposition') return task('Assess a suggestion',
    step('[name=outcome]', 'Choose a disposition', 'Accept issues that need correction, verify evidence or dismiss an inapplicable suggestion.'),
    note('Explain the outcome', 'Record the evidence or reason for this finding.'), submit('Save your assessment','The decision applies only to the current version.'));
  if (ui.command === 'finding_disposition') return task('Address a finding',
    step('[name=outcome]', 'Choose the outcome', 'Only verify a claim when the evidence supports it. Explain why the check does not apply if that is your conclusion.'),
    note('Cite your evidence', 'Explain the basis for this finding decision.'), submit('Save the disposition', 'Other findings may still need attention before approval.'));
  if (ui.command === 'approve') return task('Approve this version',
    note('Record the rationale', 'Explain how the latest creative, evidence and placement support your decision.'),
    step('[name=confirmed]', 'Confirm your review', 'Check the box only after personally verifying this version and its evidence.'),
    submit('Record approval', 'Choose Approve version ' + version.number + ' only if ready. ClearPath keeps an audit record of this decision.'));
  const ai = version.aiPreflight?.findings?.some(f=>!['verified','dismissed'].includes(version.aiDispositions?.[f.id]?.outcome)) ? link('ai-change', 'Review an AI suggestion',
    'Check the excerpt against the actual file or copy. Choose Request revision to edit a suggested fix, then send it to Marketing.') : null;
  if(!open.length && ai)
    return task('Review AI findings',checkRevision,link('ai-disposition','Record a disposition','Verify or dismiss each suggestion with evidence. Accept any issue that still needs a fix and request changes.'),ai);
  return open.length ? task('Resolve the findings', checkRevision, findings,
    link('finding-change', 'Request a change', guided ? 'Select Request change on the payment finding to carry the cited excerpt into the feedback form.' : 'Select Request change on the relevant finding to ask Marketing for a correction.'),
    ai, link('disposition', 'Or document evidence', 'If a flag is resolved with evidence or does not apply, choose Address finding and document why.'))
    : task('Decide on version ' + version.number, checkRevision, ai, evidence,
      me.permissions.includes('approve') ? link('approve', 'Review for approval', 'Choose Approve to open the decision form. Check the evidence first. A clean preflight is not an approval.') : assignment,
      link('request', 'Or request another change', 'Return the current version to Marketing if further work is needed.'));
}
