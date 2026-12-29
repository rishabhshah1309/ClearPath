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

test('draft checks create no queue record and affiliate checks preserve the approval', async () => {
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
  const approved = (await run(compliance, null, actionOn('approve', claimed, {
    note: 'Offer terms verified.', confirmed: true
  }))).data.submissions[0];
  assert.equal((await run(marketing, null, actionOn('observe_placement', approved, observation))).status, 403);
  const mismatch = (await run(compliance, null, actionOn('observe_placement', approved, {
    ...observation, copy: 'Different affiliate text.', note: 'Observed a copy change.'
  }))).data.submissions[0];
  const [followup] = mismatch.placement.followups;
  assert.equal(followup.owner, 'marketing');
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
  assert.deepEqual(rechecked.decision, approved.decision);
  assert.equal(rechecked.placement.followups[0].resolutionId, rechecked.placement.observations[2].id);
  assert.ok(rechecked.placement.followups[0].closedAt);
  assert.deepEqual(rechecked.versions, approved.versions);
});
