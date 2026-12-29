import { randomUUID } from 'node:crypto';

export class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const PRODUCTS = ['Personal loan', 'Credit card', 'Mortgage'];
const CHANNELS = ['Affiliate', 'Email', 'Web', 'Paid social'];
const CLOSED_END_RULE = 'https://www.ecfr.gov/current/title-12/chapter-X/part-1026/subpart-C/section-1026.24#p-1026.24(d)';
const OPEN_END_RULE = 'https://www.ecfr.gov/current/title-12/chapter-X/part-1026/subpart-B/section-1026.16';
const MORTGAGE_RULE = 'https://www.ecfr.gov/current/title-12/chapter-X/part-1014/section-1014.3';
const AFFILIATE_RULE = 'https://www.ftc.gov/business-guidance/resources/ftcs-endorsement-guides-what-people-are-asking';
const POLICY_VERSION = 'CP-2026.12';
const BUSINESS_ZONE = 'America/Los_Angeles';
const calendar = new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const severityOf = id => id === 'card' ? 'Review' : 'High';
const REMEDIATION_ACTIONS = ['observe_placement', 'hold_placement', 'submit_correction', 'verify_correction', 'release_hold'];
const normalizeCopy = text => text.replace(/\s+/g, ' ').trim();

function readText(input, label, limit, required = true) {
  if (input == null && !required) return '';
  if (typeof input !== 'string') throw new AppError(422, `Enter ${label}.`);
  const value = input.trim();
  if (required && !value) throw new AppError(422, `Enter ${label}.`);
  if (value.length > limit) throw new AppError(422, `${label[0].toUpperCase() + label.slice(1)} can be at most ${limit} characters.`);
  return value;
}

function choice(value, options, label) {
  if (!options.includes(value)) throw new AppError(422, `Choose ${label}.`);
  return value;
}

function url(value, required) {
  const input = readText(value, 'a placement URL', 400, required);
  if (!input) return '';
  try {
    const parsed = new URL(input);
    if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error();
    return parsed.href;
  } catch {
    throw new AppError(422, 'Enter a valid http or https placement URL.');
  }
}

function launch(value) {
  const date = readText(value, 'a launch date', 10);
  const parsed = new Date(date + 'T12:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new AppError(422, 'Enter a valid launch date.');
  }
  return date;
}

function intakeDetails(draft) {
  const channel = choice(draft.channel, CHANNELS, 'a channel');
  return {
    title: readText(draft.title, 'a creative title', 140),
    product: choice(draft.product, PRODUCTS, 'a product'),
    channel,
    launch: launch(draft.launch),
    partner: channel === 'Affiliate' ? readText(draft.partner, 'the affiliate partner name', 100) : '',
    url: url(draft.url, channel === 'Affiliate')
  };
}

export function scan(copy, product, channel) {
  const findings = [];
  const add = (id, title, excerpt, guidance, label, source) =>
    findings.push({ id, title, excerpt, guidance, label, source, severity: severityOf(id) });
  const payment = copy.match(/\$\s*\d[\d,.]*\s*(?:\/\s*(?:mo\b|month\b)|per month\b|a month\b|monthly\b)/i);
  if (payment && product !== 'Credit card') {
    add('payment', 'Advertised payment amount', payment[0], 'Check the applicable repayment terms and APR against the actual offer and how they are shown in the creative.', 'Regulation Z § 1026.24(d)', CLOSED_END_RULE);
  }
  const card = copy.match(/\b(?:\d+(?:\.\d+)?\s*%\s*(?:intro(?:ductory)?\s+)?APR|no annual fee)\b/i);
  if (card && product === 'Credit card') {
    add('card', 'Card promotion terms', card[0], 'Verify the terms of the offer and which disclosures apply to the rate or fee claim.', 'Regulation Z § 1026.16', OPEN_END_RULE);
  }
  const mortgage = copy.match(/\b(?:guaranteed (?:mortgage )?approval|government[- ](?:approved|endorsed)|pre[- ]?qualification guarantees)\b/i);
  if (mortgage && product === 'Mortgage') {
    add('mortgage', 'Mortgage representation', mortgage[0], 'Verify the claim against the product and distinguish prequalification from a commitment.', 'Regulation N § 1014.3', MORTGAGE_RULE);
  }
  if (channel === 'Affiliate' && !/\b(?:we (?:may )?(?:earn|receive) (?:a )?(?:commission|compensation)|paid partnership|sponsored by)\b/i.test(copy)) {
    add('affiliate', 'Affiliate compensation disclosure', '', 'Verify the partner’s relationship and assess whether the placement needs a clear disclosure near the recommendation.', 'FTC Endorsement Guides', AFFILIATE_RULE);
  }
  return findings;
}

function snapshot(details, data, number, at, note = '') {
  const copy = readText(data.copy, 'the exact creative copy', 5000);
  return {
    number, at, by: 'marketing', copy, note,
    evidence: readText(data.evidence, 'supporting offer evidence', 1800),
    findings: scan(copy, details.product, details.channel), dispositions: {}, policyVersion: POLICY_VERSION,
    proof: data.proof ?? null
  };
}

export function preflightDraft(role, draft) {
  requireRole(role, 'marketing');
  return snapshot(intakeDetails(draft), draft, 1, '').findings;
}

function append(item, type, role, version, at) {
  item.activity.push({ type, role, version, at });
  item.updatedAt = at;
}

function reviewDue(item, version) {
  const parts = Object.fromEntries(calendar.formatToParts(new Date(version.at)).map(part => [part.type, part.value]));
  const date = new Date(parts.year + '-' + parts.month + '-' + parts.day + 'T12:00:00Z');
  let days = version.findings.some(finding => finding.severity === 'High') ? 1 : 2;
  while (days) {
    date.setUTCDate(date.getUTCDate() + 1);
    if (date.getUTCDay() !== 0 && date.getUTCDay() !== 6) days--;
  }
  return [item.launch, date.toISOString().slice(0, 10)].sort()[0];
}

function recordDisposition(item, version, command, at) {
  const finding = version.findings.find(entry => entry.id === command.findingId);
  if (!finding) throw new AppError(422, 'Choose a finding on the current version.');
  version.dispositions ??= {};
  if (command.outcome === 'reopen') {
    if (!version.dispositions[finding.id]) throw new AppError(409, 'This finding is already open.');
    delete version.dispositions[finding.id];
    append(item, 'Finding reopened · ' + finding.title, 'compliance', version.number, at);
    return;
  }
  if (!['verified', 'not_applicable'].includes(command.outcome)) throw new AppError(422, 'Choose a finding disposition.');
  const note = readText(command.note, 'the evidence or rationale for this finding', 900);
  const record = { findingId: finding.id, outcome: command.outcome, note, at, by: 'compliance' };
  version.dispositions[finding.id] = record;
  append(item, 'Finding addressed · ' + finding.title, 'compliance', version.number, at);
  item.activity.at(-1).disposition = record;
}

function placementMatches(item, approved, content) {
  return { matchesCopy: normalizeCopy(content.copy) === normalizeCopy(approved.copy), matchesPlacement: content.url === item.url };
}

function recordObservation(item, approved, command, at, followup, correction) {
  const observations = item.placement.observations;
  if (observations.length >= 16) throw new AppError(409, 'This demo submission has reached its placement check limit.');
  const observed = { url: url(command.url, true), copy: readText(command.copy, 'the observed affiliate copy', 5000) };
  const note = readText(command.note, correction ? 'the verification rationale' : 'the observation note', 800, Boolean(correction));
  const observation = { id: randomUUID(), at, by: 'compliance', approvedVersion: approved.number, ...observed, note,
    ...placementMatches(item, approved, observed), caseRef: followup?.reference ?? null, correctionId: correction?.id ?? null };
  observations.push(observation);
  return observation;
}

function handlePlacement(item, command, at) {
  if (item.channel !== 'Affiliate' || item.status !== 'approved' || !item.decision) {
    throw new AppError(409, 'Choose an approved affiliate submission.');
  }
  const approved = item.versions.find(version => version.number === item.decision.version);
  item.placement ??= { observations: [], followups: [] };
  const { followups } = item.placement;
  const followup = followups.find(entry => !entry.closedAt);
  if (command.action === 'observe_placement') {
    const observed = recordObservation(item, approved, command, at, followup);
    if (observed.matchesCopy && observed.matchesPlacement) {
      append(item, followup ? 'Matching placement observed · ' + followup.reference : 'Affiliate placement verified', 'compliance', approved.number, at);
    } else if (!followup) {
      const reference = item.reference + '-F' + (followups.length + 1);
      observed.caseRef = reference;
      followups.push({ reference, observationId: observed.id, approvedVersion: approved.number, owner: 'compliance',
        stage: 'awaiting_hold', openedAt: at, closedAt: null, resolutionId: null, hold: null, corrections: [] });
      append(item, 'Affiliate discrepancy opened · ' + reference, 'compliance', approved.number, at);
    } else if (followup.stage === 'ready_for_release') {
      followup.stage = 'awaiting_correction';
      followup.owner = 'marketing';
      followup.resolutionId = null;
      append(item, 'New discrepancy blocked hold release · ' + followup.reference, 'compliance', approved.number, at);
    } else {
      append(item, 'Affiliate discrepancy observed · ' + followup.reference, 'compliance', approved.number, at);
    }
    return;
  }

  if (!followup || followup.reference !== command.caseRef) throw new AppError(409, 'This remediation case is no longer active.');
  const stage = followup.stage ?? 'awaiting_hold';
  if (command.action === 'hold_placement') {
    if (stage !== 'awaiting_hold' || followup.hold) throw new AppError(409, 'This placement already has a hold.');
    const reason = readText(command.note, 'a reason for the hold', 800);
    followup.hold = { placedAt: at, placedBy: 'compliance', reason, releasedAt: null };
    followup.corrections ??= [];
    followup.stage = 'awaiting_correction';
    followup.owner = 'marketing';
    append(item, 'Placement hold applied · ' + followup.reference, 'compliance', approved.number, at);
    return;
  }

  if (!followup.hold || followup.hold.releasedAt) throw new AppError(409, 'Apply a placement hold before continuing remediation.');
  if (command.action === 'submit_correction') {
    if (stage !== 'awaiting_correction') throw new AppError(409, 'This case is not waiting for a marketing correction.');
    if (followup.corrections.length >= 8) throw new AppError(409, 'This demo case has reached its correction limit.');
    followup.corrections.push({ id: randomUUID(), by: 'marketing', at, approvedVersion: approved.number,
      url: url(command.url, true), copy: readText(command.copy, 'the corrected affiliate copy', 5000),
      note: readText(command.note, 'a summary of the correction', 800), proof: command.proof ?? null });
    followup.stage = 'awaiting_verification';
    followup.owner = 'compliance';
    append(item, 'Marketing correction submitted · ' + followup.reference, 'marketing', approved.number, at);
    return;
  }

  const correction = followup.corrections.at(-1);
  if (!correction || correction.id !== command.correctionId) throw new AppError(409, 'Select the latest submitted correction.');
  if (command.action === 'verify_correction') {
    if (stage !== 'awaiting_verification') throw new AppError(409, 'This correction is no longer awaiting verification.');
    const observed = recordObservation(item, approved, command, at, followup, correction);
    const submitted = placementMatches(item, approved, correction);
    observed.correctionMatches = submitted.matchesCopy && submitted.matchesPlacement;
    const verified = observed.matchesCopy && observed.matchesPlacement && observed.correctionMatches;
    followup.stage = verified ? 'ready_for_release' : 'awaiting_correction';
    followup.owner = verified ? 'compliance' : 'marketing';
    followup.resolutionId = verified ? observed.id : null;
    append(item, (verified ? 'Correction verified · ' : 'Correction returned to Marketing · ') + followup.reference, 'compliance', approved.number, at);
    return;
  }
  if (stage !== 'ready_for_release' || !followup.resolutionId) throw new AppError(409, 'Verify the latest correction before releasing the hold.');
  followup.hold.releaseReason = readText(command.note, 'a reason for the release', 800);
  followup.hold.releasedBy = 'compliance';
  followup.hold.releasedAt = at;
  followup.stage = 'closed';
  followup.owner = null;
  followup.closedAt = at;
  append(item, 'Placement hold released · ' + followup.reference, 'compliance', approved.number, at);
}

export function apply(workspace, role, command, now = new Date()) {
  const at = now.toISOString();
  const { action } = command;
  if (action === 'submit') {
    requireRole(role, 'marketing');
    if (workspace.submissions.length >= 16) throw new AppError(409, 'This demo workspace has reached its submission limit.');
    const details = intakeDetails(command);
    const version = snapshot(details, command, 1, at);
    const item = {
      id: randomUUID(), reference: 'CP-' + (101 + workspace.submissions.length), ...details,
      status: 'submitted', revision: 1, versions: [version], changes: [], decision: null, activity: []
    };
    item.reviewDue = reviewDue(item, version);
    append(item, 'Submitted for review', role, 1, at);
    workspace.submissions.unshift(item);
    return item.id;
  }

  const placementAction = REMEDIATION_ACTIONS.includes(action);
  if (!placementAction && !['claim', 'request_changes', 'revise', 'approve', 'finding_disposition'].includes(action)) {
    throw new AppError(400, 'Unknown workflow action.');
  }
  requireRole(role, ['revise', 'submit_correction'].includes(action) ? 'marketing' : 'compliance');
  const item = workspace.submissions.find(record => record.id === command.id);
  if (!item) throw new AppError(404, 'Submission unavailable.');
  const current = item.versions.at(-1);
  if (command.revision !== item.revision || command.version !== current.number) {
    throw new AppError(409, 'The submission changed in another session. Refresh it before continuing.');
  }

  if (action === 'claim') {
    requireStatus(item, ['submitted', 'resubmitted']);
    item.status = 'in_review';
    append(item, 'Review started', role, current.number, at);
  }
  if (action === 'request_changes') {
    requireStatus(item, ['in_review']);
    const note = readText(command.note, 'the changes required', 1600);
    const quote = readText(command.quote, 'the cited excerpt', 320, false);
    if (quote && !current.copy.includes(quote)) throw new AppError(422, 'Choose an excerpt from this version of the creative.');
    const findingId = command.findingId || '';
    if (findingId && !current.findings.some(finding => finding.id === findingId)) {
      throw new AppError(422, 'Choose a finding on the current version.');
    }
    item.changes.push({ version: current.number, note, quote, findingId, at, by: role });
    item.status = 'changes_requested';
    append(item, 'Changes requested', role, current.number, at);
  }
  if (action === 'revise') {
    requireStatus(item, ['changes_requested']);
    if (item.versions.length >= 8) throw new AppError(409, 'This demo submission has reached its version limit.');
    const note = readText(command.note, 'a summary of what changed', 900);
    const data = { ...command, proof: command.proof ?? (command.keepProof === true ? current.proof : null) };
    const revised = snapshot(item, data, current.number + 1, at, note);
    if (revised.copy === current.copy && revised.evidence === current.evidence && revised.proof?.id === current.proof?.id) {
      throw new AppError(422, 'Update the creative, proof, or evidence before resubmitting.');
    }
    item.versions.push(revised);
    item.status = 'resubmitted';
    item.reviewDue = reviewDue(item, revised);
    append(item, 'Revision submitted', role, revised.number, at);
  }
  if (action === 'finding_disposition') {
    requireStatus(item, ['in_review']);
    recordDisposition(item, current, command, at);
  }
  if (action === 'approve') {
    requireStatus(item, ['in_review']);
    if (current.findings.some(finding => !current.dispositions?.[finding.id])) {
      throw new AppError(409, 'Address every finding on this version before approval. You can also request changes from marketing.');
    }
    if (command.confirmed !== true) throw new AppError(422, 'Confirm that you reviewed this version, its evidence, and its placement.');
    item.decision = { version: current.number, at, by: role, rationale: readText(command.note, 'the approval rationale', 1600) };
    item.status = 'approved';
    append(item, 'Approved', role, current.number, at);
  }
  if (placementAction) handlePlacement(item, command, at);
  item.revision++;
  return item.id;
}

function requireRole(actual, expected) {
  if (actual !== expected) throw new AppError(403, `This action is available to ${expected} only.`);
}

function requireStatus(item, allowed) {
  if (!allowed.includes(item.status)) throw new AppError(409, 'This submission is no longer at the required review stage.');
}
