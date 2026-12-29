import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { makeHandler, memoryStore } from '../lib/server.mjs';

const endpoint = 'https://review.example/api/workspace';
const draft = {
  action: 'submit', title: 'Personal loan landing page', product: 'Personal loan', channel: 'Affiliate',
  partner: 'RateBridge', launch: '2027-01-14', url: 'https://ratebridge.example/offer',
  copy: 'Payments from $199/month. We may earn a commission if you apply.',
  evidence: 'Illustrative offer terms PL-104.'
};
const actionOn = (action, item, extra = {}) => ({
  action, id: item.id, revision: item.revision, version: item.versions.at(-1).number, ...extra
});

function harness(handler) {
  return async (key, id, command, origin = new URL(endpoint).origin) => {
    const headers = { origin };
    if (key) headers.authorization = 'Bearer ' + key;
    if (command) headers['content-type'] = 'application/json';
    const response = await handler(new Request(endpoint, {
      method: command ? 'POST' : 'GET', headers,
      body: command ? JSON.stringify({ requestId: id || randomUUID(), ...command }) : undefined
    }));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return { status: response.status, data: await response.json() };
  };
}

test('shared workflow across distinct roles preserves versions, feedback and approval', async () => {
  const run = harness(makeHandler(memoryStore()));
  const created = await run(null, null, { action: 'create' });
  assert.equal(created.status, 201);
  const { marketing, compliance } = created.data;
  assert.notEqual(marketing, compliance);
  assert.deepEqual((await run(compliance)).data.submissions, []);
  assert.equal((await run(compliance, null, draft)).status, 403);

  const requestId = randomUUID();
  const submitted = await run(marketing, requestId, draft);
  assert.equal(submitted.status, 200);
  assert.equal((await run(marketing, requestId, draft)).data.submissions.length, 1);
  assert.equal((await run(marketing, requestId, { ...draft, title: 'Different content' })).status, 409);
  assert.equal(submitted.data.keys, undefined);
  const initial = (await run(compliance)).data.submissions[0];
  assert.equal(initial.id, submitted.data.selectedId);
  assert.equal(initial.versions[0].findings[0].id, 'payment');
  assert.equal((await run(marketing, null, actionOn('claim', initial))).status, 403);
  const claimed = (await run(compliance, null, actionOn('claim', initial))).data.submissions[0];
  assert.equal(claimed.status, 'in_review');

  const request = actionOn('request_changes', claimed, { quote: '$199/month', note: 'Remove or substantiate the payment claim.' });
  assert.equal((await run(compliance, null, request)).status, 200);
  const returned = (await run(marketing)).data.submissions[0];
  assert.equal(returned.status, 'changes_requested');
  assert.equal(returned.changes[0].version, 1);
  const revised = await run(marketing, null, actionOn('revise', returned, {
    copy: 'Explore personal loans. We may earn a commission if you apply.',
    evidence: draft.evidence,
    note: 'Removed the payment claim.'
  }));
  assert.equal(revised.status, 200);
  const versionTwo = (await run(compliance)).data.submissions[0];
  assert.equal(versionTwo.status, 'resubmitted');
  assert.equal(versionTwo.versions[0].copy, draft.copy);
  assert.deepEqual(versionTwo.versions[1].findings, []);
  assert.equal((await run(compliance, null, actionOn('approve', claimed, { note: 'Stale', confirmed: true }))).status, 409);
  const secondClaim = (await run(compliance, null, actionOn('claim', versionTwo))).data.submissions[0];
  assert.equal((await run(compliance, null, actionOn('approve', secondClaim, { note: 'Missing confirmation' }))).status, 422);

  const approve = actionOn('approve', secondClaim, { note: 'Verified revised copy against offer brief.', confirmed: true });
  const approvals = await Promise.all([run(compliance, randomUUID(), approve), run(compliance, randomUUID(), approve)]);
  assert.deepEqual(approvals.map(result => result.status).sort(), [200, 409]);
  const approved = (await run(marketing)).data.submissions[0];
  assert.equal(approved.status, 'approved');
  assert.equal(approved.decision.version, 2);
  assert.equal(approved.activity.length, 6);
  assert.equal((await run(marketing, null, actionOn('revise', approved, { copy: 'New unreviewed copy', evidence: draft.evidence, note: 'Edit' }))).status, 409);
});

test('requires a valid role link and isolates workspaces', async () => {
  let now = new Date('2027-01-01T12:00:00Z');
  const run = harness(makeHandler(memoryStore(), () => now));
  const first = (await run(null, null, { action: 'create' })).data;
  const second = (await run(null, null, { action: 'create' })).data;
  assert.equal((await run(null)).status, 401);
  assert.equal((await run(first.marketing.split('.')[0] + '.' + second.marketing.split('.')[1])).status, 401);
  assert.equal((await run(first.marketing, null, draft, 'https://somewhere.example')).status, 403);
  assert.equal((await run(first.marketing, null, { ...draft, partner: '' })).status, 422);
  assert.equal((await run(first.marketing, null, { ...draft, url: 'javascript:alert(1)' })).status, 422);
  assert.equal((await run(first.marketing, null, draft)).status, 200);
  assert.deepEqual((await run(second.compliance)).data.submissions, []);
  now = new Date('2027-01-08T12:00:00Z');
  assert.equal((await run(first.marketing)).status, 401);
});

test('draft checks and placement remediation protect the approved snapshot', async () => {
  const run = harness(makeHandler(memoryStore()));
  const { marketing, compliance } = (await run(null, null, { action: 'create' })).data;
  const preview = { ...draft, action: 'preflight' };
  assert.equal((await run(compliance, null, preview)).status, 403);
  assert.equal((await run(marketing, null, { ...preview, evidence: '' })).status, 422);
  const checked = await run(marketing, null, preview);
  assert.equal(checked.status, 200);
  assert.equal(checked.data.findings[0].excerpt, '$199/month');
  assert.deepEqual((await run(compliance)).data.submissions, []);

  const submitted = (await run(marketing, null, draft)).data.submissions[0];
  const observation = { url: draft.url, copy: submitted.versions[0].copy };
  assert.equal((await run(compliance, null, actionOn('observe_placement', submitted, observation))).status, 409);
  const claimed = (await run(compliance, null, actionOn('claim', submitted))).data.submissions[0];
  const approvalNote = { note: 'Offer terms verified.', confirmed: true };
  assert.equal((await run(compliance, null, actionOn('approve', claimed, approvalNote))).status, 409);
  const finding = { findingId: 'payment', outcome: 'verified', note: 'Compared the claim with the documented offer terms.' };
  assert.equal((await run(marketing, null, actionOn('finding_disposition', claimed, finding))).status, 403);
  assert.equal((await run(compliance, null, actionOn('finding_disposition', claimed, { ...finding, note: '' }))).status, 422);
  const reviewed = (await run(compliance, null, actionOn('finding_disposition', claimed, finding))).data.submissions[0];
  assert.equal(reviewed.versions[0].dispositions.payment.note, finding.note);
  const reopened = (await run(compliance, null, actionOn('finding_disposition', reviewed, { ...finding, outcome: 'reopen' }))).data.submissions[0];
  assert.equal((await run(compliance, null, actionOn('approve', reopened, approvalNote))).status, 409);
  const addressed = (await run(compliance, null, actionOn('finding_disposition', reopened, finding))).data.submissions[0];
  const approved = (await run(compliance, null, actionOn('approve', addressed, approvalNote))).data.submissions[0];
  assert.equal((await run(marketing, null, actionOn('observe_placement', approved, observation))).status, 403);
  const mismatch = (await run(compliance, null, actionOn('observe_placement', approved, {
    ...observation, copy: 'Different affiliate text.', note: 'Observed a copy change.'
  }))).data.submissions[0];
  const [followup] = mismatch.placement.followups;
  assert.equal(followup.owner, 'compliance');
  assert.equal(followup.stage, 'awaiting_hold');
  assert.equal(followup.reference, 'CP-101-F1');
  assert.equal(followup.closedAt, null);
  assert.equal(mismatch.placement.observations[0].matchesPlacement, true);
  assert.equal(mismatch.placement.observations[0].matchesCopy, false);
  assert.equal((await run(marketing)).data.submissions[0].placement.followups[0].reference, followup.reference);
  assert.equal((await run(compliance, null, actionOn('observe_placement', approved, observation))).status, 409);

  const wrongUrl = (await run(compliance, null, actionOn('observe_placement', mismatch, {
    ...observation, url: 'https://ratebridge.example/other'
  }))).data.submissions[0];
  assert.equal(wrongUrl.placement.observations[1].matchesCopy, true);
  assert.equal(wrongUrl.placement.observations[1].matchesPlacement, false);
  assert.equal(wrongUrl.placement.followups.length, 1);
  assert.equal(wrongUrl.placement.followups[0].closedAt, null);
  const rechecked = (await run(compliance, null, actionOn('observe_placement', wrongUrl, observation))).data.submissions[0];
  assert.equal(rechecked.status, 'approved');
  assert.equal(rechecked.placement.followups[0].closedAt, null);

  const caseRef = followup.reference;
  const useCase = (action, item, extra = {}) => actionOn(action, item, { caseRef, ...extra });
  const submitCorrection = { ...observation, note: 'Restored the approved affiliate copy.' };
  assert.equal((await run(marketing, null, useCase('submit_correction', rechecked, submitCorrection))).status, 409);
  assert.equal((await run(marketing, null, useCase('hold_placement', rechecked, { note: 'Pause unapproved placement.' }))).status, 403);
  assert.equal((await run(compliance, null, useCase('hold_placement', rechecked))).status, 422);
  const held = (await run(compliance, null, useCase('hold_placement', rechecked, { note: 'Pause unapproved placement.' }))).data.submissions[0];
  assert.equal(held.placement.followups[0].stage, 'awaiting_correction');
  assert.equal(held.placement.followups[0].owner, 'marketing');
  assert.equal(held.placement.followups[0].hold.releasedAt, null);
  assert.equal((await run(compliance, null, useCase('submit_correction', held, submitCorrection))).status, 403);
  const sent = (await run(marketing, null, useCase('submit_correction', held, submitCorrection))).data.submissions[0];
  const correction = sent.placement.followups[0].corrections[0];
  const verify = { ...observation, note: 'Compared observed URL and copy to the approval.', correctionId: correction.id };
  const release = { note: 'Verified the latest marketing correction.', correctionId: correction.id };
  assert.equal((await run(compliance, null, useCase('release_hold', sent, release))).status, 409);
  assert.equal((await run(marketing, null, useCase('verify_correction', sent, verify))).status, 403);
  assert.equal((await run(compliance, null, useCase('verify_correction', sent, { ...verify, correctionId: 'wrong-version' }))).status, 409);
  const returned = (await run(compliance, null, useCase('verify_correction', sent, {
    ...verify, copy: 'Publisher still displays the previous copy.'
  }))).data.submissions[0];
  assert.equal(returned.placement.followups[0].stage, 'awaiting_correction');
  assert.equal(returned.placement.followups[0].hold.releasedAt, null);
  const resent = (await run(marketing, null, useCase('submit_correction', returned, {
    ...submitCorrection, note: 'The affiliate republished the correction.'
  }))).data.submissions[0];
  const latestCorrection = resent.placement.followups[0].corrections.at(-1);
  const verified = (await run(compliance, null, useCase('verify_correction', resent, {
    ...verify, correctionId: latestCorrection.id
  }))).data.submissions[0];
  assert.equal(verified.placement.followups[0].stage, 'ready_for_release');
  assert.equal(verified.placement.followups[0].hold.releasedAt, null);
  assert.equal((await run(marketing, null, useCase('release_hold', verified, { ...release, correctionId: latestCorrection.id }))).status, 403);
  assert.equal((await run(compliance, null, useCase('release_hold', verified, release))).status, 409);
  const released = (await run(compliance, null, useCase('release_hold', verified, { ...release, correctionId: latestCorrection.id }))).data.submissions[0];
  const closed = (await run(marketing)).data.submissions[0].placement.followups[0];
  assert.equal(closed.stage, 'closed');
  assert.equal(closed.hold.releasedBy, 'compliance');
  assert.ok(closed.hold.releasedAt);
  assert.equal(closed.resolutionId, verified.placement.observations.at(-1).id);
  assert.deepEqual(released.decision, approved.decision);
  assert.deepEqual(released.versions, approved.versions);
});

test('guided demo has realistic mixed queue states and review targets', async () => {
  const now = new Date('2027-01-04T17:00:00Z');
  const run = harness(makeHandler(memoryStore(), () => now));
  const { compliance } = (await run(null, null, { action: 'create', sample: true })).data;
  const data = (await run(compliance)).data;
  const guided = data.submissions.find(item => item.id === data.demoId);
  assert.equal(guided.product, 'Personal loan');
  assert.equal(guided.status, 'submitted');
  assert.equal(guided.reviewDue, '2027-01-04');
  assert.deepEqual(new Set(data.submissions.map(item => item.status)), new Set(['submitted', 'in_review', 'approved']));
});

test('creative proofs are versioned, downloadable in their workspace, and absent from queue data', async () => {
  const handler = makeHandler(memoryStore());
  const run = harness(handler);
  const { marketing, compliance } = (await run(null, null, { action: 'create' })).data;
  const outsider = (await run(null, null, { action: 'create' })).data.compliance;
  const proofData = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==';
  const payload = { action: 'attach_proof', name: '../sample.png', data: proofData };
  assert.equal((await run(compliance, null, payload)).status, 403);
  assert.equal((await run(marketing, null, { ...payload, data: Buffer.from('<svg>').toString('base64') })).status, 422);
  const attached = await run(marketing, null, payload);
  assert.equal(attached.status, 201);
  assert.equal(attached.data.data, undefined);
  assert.equal(attached.data.type, 'image/png');
  const getProof = (authorization, id) => handler(new Request(endpoint + '?proof=' + id, {
    headers: { authorization: 'Bearer ' + authorization }
  }));
  assert.equal((await getProof(compliance, attached.data.id)).status, 404);
  const intake = await run(marketing, null, { ...draft, proofId: attached.data.id });
  const initial = intake.data.submissions[0];
  assert.equal(initial.versions[0].proof.id, attached.data.id);
  assert.equal(initial.versions[0].proof.data, undefined);
  const proof = await getProof(compliance, attached.data.id);
  assert.equal(proof.status, 200);
  assert.equal((await proof.json()).data, proofData);
  assert.equal((await getProof(outsider, attached.data.id)).status, 404);
  const claimed = (await run(compliance, null, actionOn('claim', initial))).data.submissions[0];
  const returned = (await run(compliance, null, actionOn('request_changes', claimed, {
    note: 'Replace the copy and proof.', findingId: 'payment'
  }))).data.submissions[0];
  const revised = (await run(marketing, null, actionOn('revise', returned, {
    copy: 'Explore personal loans. We may earn a commission.', evidence: draft.evidence, note: 'Updated the copy.'
  }))).data.submissions[0];
  assert.equal(revised.versions[0].proof.id, attached.data.id);
  assert.equal(revised.versions[1].proof, null);
  assert.equal((await getProof(compliance, attached.data.id)).status, 200);
});
