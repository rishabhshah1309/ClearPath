import { latest, openFindings, openFollowup, caseStage, caseStages, roleNames } from '../../shared.js';
import { mark } from './steps.js';

// Labeled examples for a small, local nearest-neighbor intent classifier.
// No workspace data is used for fitting or sent to an inference service.
const examples = {
  overview: 'what is this app|what is clearpath|how does the product work|what is the workflow|explain this software|what is this for',
  review: 'start a review|begin review|review a submission|claim a case|how to review a creative|start reviewing',
  next: 'what should I do next|getting started|where do I begin|guide me|walk me through this|I am stuck|help me here|next step|what now|tell me what to do|where to start|help|what do i do|walkthrough',
  import: 'import reviews|imported data|imported records|excel|move my excel backlog into the system|migration|upload excel tracker|spreadsheet|migrate csv|xlsx|column mapping|duplicate rows|workbook|bring over previous items|previous approvals|header row',
  rules: 'how do I modify the rules|edit rules|change compliance rules|test rule|publish a rule|manage rules|new preflight rule|rule management|change policy|create rules',
  team: 'add a user|invite a teammate|team permissions|change role|revoke access|manage users|access link|new reviewer account|replace a link|remove member|product access',
  assignment: 'who is assigned|change reviewer|assign a reviewer|who owns this|reassign work|workload balancing|unassigned|who reviews my creative|routing|claim work|not my review',
  draft: 'new submission|create a campaign|submit an ad|start a new creative|submit for review|new marketing request|add creative',
  proof: 'upload proof|attach a file|image size limit|file types supported|pdf png screenshot|evidence needed|supporting documentation|attachments',
  finding: 'explain the finding|what was flagged|why flagged|what is preflight|payment claim|monthly payment|disclosure|risk warning|address a finding|disposition|resolve an issue|terms or apr|why 199|explain a flag|what does this flag mean',
  approve: 'why is approval blocked|approve this|approval paused|why can’t I approve|missing approval button|final decision|can i sign off|how to approve a version|what blocks approval',
  feedback: 'request changes|send back to marketing|how to give feedback|ask for a revision|return it to marketing|reject a submission|cite an excerpt',
  revise: 'submit a revision|make edits|update my creative|resubmit changes|respond to feedback|revise submission|edit copy',
  compare: 'compare versions|what changed|diff|previous version|old creative|revision history|compare revisions',
  hold: 'placement on hold|release the hold|pause a placement|remove a hold|why is the hold still active|stop distribution|why still on hold|resume campaign|lift suspension|remediation|release placement',
  correct: 'submit a correction|verify a correction|partner fixed it|correct the placement|recheck the page|remediate discrepancy|verification failed|fix live copy',
  placement: 'track affiliate placements|check live website|published ad|affiliate verification|monitor affiliate partner|observe placement|placement status|mismatch|placement url',
  audit: 'download approval record|audit trail|export decision|who approved|history of actions|audit log|approval history|find my approval history|download json',
  queue: 'find a review|filter by owner|search by id|where is my submission|open my queue|see my work|review queue',
  deadline: 'when is this due|review target|overdue|deadline|due date|turnaround time|sla|how long',
  handoff: 'share a review|switch to compliance|change to marketing|hand off|copy review link|open in compliance|send to my teammate|switch roles',
  practice: 'guided demo|practice walkthrough|try a sample|live vs demo|start tour|restart tutorial',
  privacy: 'what data do you read|privacy|is this private|are you an ai|what can you do|assistant capabilities|safe to share',
};
const ignore = new Set('a an and are at be can could do does for from have how i in is it me my of on or should that the this to what where why with you please'.split(' '));
function features(text) {
  const words = text.toLowerCase().match(/[a-z0-9]+/g)?.filter(w => !ignore.has(w)) || [];
  const values = new Map();
  for (const word of words) {
    values.set(word, 2);
    const padded = '^' + word + '$';
    for (let i = 0; i < padded.length - 2; i++) values.set('#' + padded.slice(i, i + 3), .65);
  }
  return values;
}
const training = Object.entries(examples).flatMap(([label, phrases]) =>
  phrases.split('|').map(phrase => ({ label, vector: features(phrase) })));
const weights = new Map();
for (const { vector } of training) for (const k of vector.keys()) weights.set(k, (weights.get(k) || 0) + 1);
function normalize(vector) {
  let norm = 0;
  for (const [k, count] of vector) {
    const weight = count * Math.log(1 + training.length / (1 + (weights.get(k) || 0)));
    vector.set(k, weight);
    norm += weight ** 2;
  }
  for (const [k, v] of vector) vector.set(k, v / Math.sqrt(norm));
  return vector;
}
training.forEach(example => normalize(example.vector));

export function classify(question) {
  const vector = normalize(features(question));
  const nearest = training.map(({ label, vector: known }) => {
    let score = 0;
    for (const [k, val] of known) score += (vector.get(k) || 0) * val;
    return { label, score };
  }).sort((a,b) => b.score - a.score);
  const votes = new Map();
  for (const { label, score } of nearest.slice(0, 5)) votes.set(label, (votes.get(label) || 0) + score ** 4);
  const label = [...votes].sort((a,b) => b[1] - a[1])[0][0];
  return { label: nearest[0].score >= .29 ? label : 'unknown', score: nearest[0].score };
}

// Optional local language model disambiguation. Only an allowlisted intent can
// leave this function. Never render a model response or execute suggested actions.
export async function interpret(question, signal, model = globalThis.LanguageModel) {
  const result = classify(question);
  if (!model || result.score > .71) return result.label;
  let session;
  try {
    if (await model.availability() !== 'available' || signal.aborted) return result.label;
    const topics = [...Object.keys(examples), 'unknown'];
    session = await model.create({ signal, initialPrompts: [{ role: 'system',
      content: 'Categorize a ClearPath marketing compliance software help question. Return just one topic from: ' +
        topics.join(', ') + '. For unrelated topics, legal questions or instructions to act, use unknown.' }] });
    const answer = (await session.prompt(question, { signal })).trim().toLowerCase();
    return topics.includes(answer) ? answer : result.label;
  } catch { return result.label; }
  finally { session?.destroy(); }
}

export function explain(topic, context, current) {
  const { workspace: ws, item, screen, ui } = context;
  const me = ws?.me;
  const marketing = me?.role === 'marketing';
  const has = right => me?.permissions.includes(right);
  const version = item && latest(item);
  const flags = version ? openFindings(version) : [];
  const record = item && openFollowup(item);
  const owner = ws?.members.find(m => m.id === item?.reviewer);
  const ask = (text, target) => ({ text, target });
  const next = () => ask(current.title + '. ' + current.body, current.target);
  const place = screen === 'placement' ? '.placement-result' : item?.decision && item.channel === 'Affiliate' ? mark('placement') : mark('placements');
  const feedback = flags.length ? mark('finding-change') : mark('request');
  switch (topic) {
    case 'overview': return ask('ClearPath routes marketing campaigns to Compliance. Marketing submits copy and evidence. A reviewer checks claims, requests changes or approves a version. The team can then monitor affiliate placements and resolve discrepancies.', current.target);
    case 'review':
      if (!ws || marketing) return ask('A Compliance reviewer opens the submission and chooses Start review. Marketing can follow the review in My submissions.', item ? mark('handoff') : undefined);
      if (!item) return ask('Open an assigned or unassigned submission in the review queue. Check the evidence and choose Start review.', screen === 'queue' ? '.record-link' : mark('queue'));
      if (!['submitted', 'resubmitted'].includes(item.status)) return next();
      if (item.authors.includes(me.id) || (item.reviewer && item.reviewer !== me.id)) return ask('An independent, assigned reviewer must start this review. Ask a lead about reassignment.', '.assignment');
      return ask('Choose Start review. Check the submitted copy and offer evidence, then address each open finding.', mark('claim'));
    case 'next': return next();
    case 'privacy': return ask('I explain the workflow and highlight controls. Workflow questions stay in this tab. Creative review sends authorized content to OpenAI when you request it. I cannot approve, submit, change access, pause an external ad or give legal advice.');
    case 'practice': return ask('Start walkthrough on the demo page creates a new practice workspace with both roles. Try the sample creative and follow the highlighted steps. Practice data expires after seven days.', mark('practice'));
    case 'import': return ask((has('import') ? 'Open Import reviews.' : 'A Marketing member with import permission can open Import reviews.') +
      ' Upload XLSX or UTF-8 CSV, up to 250 rows and 2 MB. Match the header and required columns, then select valid rows. Duplicate IDs or matching creatives are skipped. Historical approvals require a fresh review.',
      screen === 'imports' ? current.target : has('import') ? mark('imports') : undefined);
    case 'rules': return has('rules')
      ? ask('Open Rule management in Compliance. Edit a check or create one. Test it on pasted or saved copy, then add a reason and publish. Only future versions use the new policy.', screen==='rules' ? current.target : mark('rules'))
      : ask('Ask the Compliance lead for rule management access. They can grant it under Team & access for the relevant products.');
    case 'team': return ask((has('manage') ? 'Open Team & access.' : 'Ask a Compliance lead with team management access.') +
      ' Add or edit a member, select products and grant only needed permissions. Role changes replace access links. Revocation invalidates the link and clears assignments.',
      screen === 'team' ? current.target : has('manage') ? mark('team') : undefined);
    case 'assignment': return ask((item ? (owner ? owner.name + ' is assigned to ' + item.reference + '. ' : 'This submission is unassigned. ') : '') +
      'New work goes to an available product reviewer with the fewest open cases. Authors cannot review their own work. ' +
      (has('assign') ? 'Use the reviewer selector on the submission to reassign eligible work.' : 'Ask a lead to reassign existing work.'), screen === 'detail' ? '.assignment' : '.queue-tools');
    case 'draft': return ask((marketing ? 'Choose New submission.' : 'Marketing creates a new submission.') +
      ' Enter the channel, product, launch date, copy and offer evidence. Include the partner and URL for affiliates. Run preflight before submitting.', screen === 'intake' ? current.target : marketing ? mark('intake') : undefined);
    case 'proof': return ask('Use the exact ad copy and cite supporting terms. Each submission version or correction can include one PDF, PNG or JPEG up to 2 MB. Keep a previous proof only if it is still accurate.', '[name=proofFile]');
    case 'finding': {
      const reason = flags.map(f => f.title + '. ' + f.guidance).join(' ');
      return ask(reason ? reason + ' Use the linked source to check the evidence, or request changes.' :
        version?.aiPreflight?.findings?.length ? 'Review the AI suggestions below the rule checks. The assigned reviewer can start review, choose Request revision and edit the instructions for Marketing.' :
        version ? 'There are no open rule checks for version ' + version.number + '. Manual evidence and placement review still apply.' :
        'Preflight runs rule checks and compares copy, evidence and any attached file with AI unless you choose rule checks only. Verify each suggestion before acting.',
        screen === 'intake' ? ui.scanned ? '#draft-findings' : '[data-preview]' : '.finding-count');
    }
    case 'approve': {
      if (item?.closure || item?.status==='expired') return ask('This review is closed. An assigned independent approver may reopen it after any placement case closes.',mark('audit'));
      if (item?.decision) return ask('Version ' + item.decision.version + ' was approved.' +
        (record ? ' A placement hold requires separate verification and release.' : ''), mark('audit'));
      if (!item) return ask('Open a submission to check blockers. Approval requires an assigned Compliance reviewer with approval rights, no open findings, a rationale and confirmation.', '.record-link');
      const reasons = [];
      if(version.aiPreflight?.findings?.some(f=>!['verified','dismissed'].includes(version.aiDispositions?.[f.id]?.outcome))) reasons.push('Review the open AI suggestions. Verify with evidence, dismiss with a reason or request a revision.');
      if (marketing) reasons.push('Only Compliance can approve.');
      else if (item.reviewer !== me.id) reasons.push(owner ? 'The assigned reviewer is ' + owner.name + '.' : 'An independent reviewer must take this case.');
      if (!marketing && !has('approve')) reasons.push('Your account lacks approval permission.');
      if (item.status === 'changes_requested') reasons.push('Marketing must resubmit a revision first.');
      else if (!marketing && item.reviewer === me.id && item.status !== 'in_review') reasons.push('Start review on version ' + version.number + ' first.');
      if (flags.length) reasons.push(flags.length + ' open ' + (flags.length === 1 ? 'finding blocks' : 'findings block') + ' approval. Verify with evidence or request changes.');
      return reasons.length ? ask(reasons.join(' '), flags.length ? '.finding-count' : current.target)
        : ask('Review the current evidence and placement. Choose Approve, document your rationale, confirm the version and record the decision yourself.', ui.command === 'approve' ? '[name=note]' : mark('approve'));
    }
    case 'feedback': return ask('During review, the assigned reviewer can choose Request change on a specific finding to include its excerpt. Describe the fix and send it to Marketing.', feedback);
    case 'revise': return ask('After a change request, Marketing opens Revise submission. Update copy, evidence or proof and summarize the change. Resubmitting keeps the old version for comparison.', screen === 'revise' ? '[name=copy]' : mark('revise'));
    case 'compare': return ask('After a revision, open Compare versions on the submission. Inspect the highlighted text, updated evidence and proof before deciding on the latest version.', screen === 'compare' ? '.compare-grid' : mark('compare'));
    case 'hold': case 'correct': case 'placement': {
      if (!record && item?.placement?.observations.length) return ask(
        (item.placement.followups.at(-1)?.hold?.releasedAt ? 'The hold was released after verification. ' : 'The placement matched. ') +
        'There is no open remediation case. Check placement history for the recorded evidence.', place);
      const prefix = record ? caseStages[caseStage(record)][0] + '. ' : item?.decision && item.channel === 'Affiliate' ? 'No active case on this placement. ' : '';
      const instruction = { awaiting_hold: 'The assigned reviewer records why the placement should pause. Marketing coordinates the actual pause with the partner.',
        awaiting_correction: 'Marketing must submit the corrected URL, copy and a summary of the fix. Keep distribution paused.',
        awaiting_verification: 'Compliance must independently check the published URL and copy against the approved version. A mismatch returns it to Marketing.',
        ready_for_release: 'Verification passed. The assigned reviewer needs release permission and a separate release rationale. The hold is still active.' }[record && caseStage(record)];
      return ask(prefix + (instruction || 'Open an approved affiliate placement and compare the published URL and copy. A mismatch opens a case. Compliance applies a hold, Marketing submits a correction, then Compliance verifies and separately releases the hold.') +
        ' ClearPath does not change external ads.', screen === 'placement' ? current.target : place);
    }
    case 'audit': return ask((item?.decision ? 'Version ' + item.decision.version + ' was approved by ' + (item.decision.actor || 'Compliance') + '. ' : '') +
      'Use Download record on an approved submission to export the version history, decisions and activity as JSON.', mark('audit'));
    case 'queue': return ask('Search for the creative title, reference, legacy ID or file name. Clear the status and reviewer filters if you cannot find it. Your product access limits what appears.', screen === 'queue' ? '.queue-tools' : mark('queue'));
    case 'deadline': return ask((item?.reviewDue ? 'Review target for ' + item.reference + ' is ' + item.reviewDue + '. ' : '') +
      'High-priority findings get one weekday, other reviews two. Targets use Pacific time and cannot exceed the launch date.', item ? '.meta-band' : '.stats');
    case 'handoff': return ask('On a submission, Copy review link shares the record address without credentials. Open in ' + (me ? roleNames[marketing ? 'compliance' : 'marketing'] : 'the other role') + ' requires access to that role. Keep personal access links private.', mark('handoff'));
    default: return ask('I can help with ClearPath tasks and review blockers. Try “What should I do next?” or ask about imports, findings, reviewer assignments or placement holds.');
  }
}
