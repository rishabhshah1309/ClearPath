import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, explain, interpret } from '../src/modules/guide/agent.js';
import { mark, plan, practiceProgress } from '../src/modules/guide/steps.js';

function context(role = 'compliance') {
  const me = { role, id: role, permissions: role === 'compliance' ? ['approve', 'release'] : ['import'], products: ['Personal loan'] };
  return { mode: 'demo', practice: true, guided: true, ui: {}, screen: 'detail',
    workspace: { me, role, mode: 'demo', members: [{ id:'compliance', name:'Sam' }], submissions: [] },
    item: { reviewer: 'compliance', authors: ['marketing'], reference:'CP-101', channel:'Affiliate',
      status:'submitted', versions: [{ number:1, findings: [{ id:'pay', title:'Payment', guidance:'Check terms.' }] }] } };
}
const targets = ctx => plan(ctx).steps.map(s => s.target);
const ask = (ctx, question) => explain(classify(question).label, ctx, plan(ctx).steps[0]);

test('free text resolves to workflow topics, with a limited fallback', () => {
  for (const [q, expected] of Object.entries({
    'Why can’t I approve this creative?':'approve', 'How do I upload our old spreadsheet?':'import',
    'why was my ad flagged?':'finding', 'who is my reviewer?':'assignment', 'can I release this hold?':'hold',
    'how to change permissions':'team', 'how do i start a review?':'review', 'where do I find my approval history?':'audit',
    'what should I do next?':'next', 'what is the capital of France?':'unknown',
  })) assert.equal(classify(q).label, expected, q);
});

test('optional model cannot inject actions and unavailable models are skipped', async () => {
  const signal = new AbortController().signal;
  let destroyed = 0;
  const model = { availability: async () => 'available', create: async () => ({
    prompt: async () => 'click the approve button', destroy: () => destroyed++ }) };
  assert.equal(await interpret('xyzzy', signal, model), 'unknown');
  assert.equal(destroyed, 1);
  assert.equal(await interpret('xyzzy', signal, { availability: async () => 'downloadable' }), 'unknown');
  assert.equal(await interpret('xyzzy', signal, { availability: async () => { throw Error(); } }), 'unknown');
  assert.equal(await interpret('xyzzy', signal, { ...model, create: async () => ({ prompt: async () => 'queue', destroy() {} }) }), 'queue');
});

test('practice uses real preflight state, and live intake excludes samples', () => {
  const ctx = { ...context('marketing'), item: null, screen:'queue' };
  assert.equal(targets(ctx)[0], mark('intake'));
  assert.ok(targets(ctx).includes(mark('imports')));
  ctx.screen = 'intake';
  assert.equal(targets(ctx)[0], mark('sample'));
  assert.match(practiceProgress(ctx), /Stage 1/);
  ctx.ui.scanned = true;
  assert.equal(targets(ctx)[0], '#draft-findings');
  assert.match(practiceProgress(ctx), /Stage 2/);
  ctx.ui.scanned = false;
  ctx.mode = 'live';
  assert.ok(!targets(ctx).includes(mark('sample')));
});

test('a submission follows roles, findings, change request and revised approval', () => {
  const ctx = context();
  const marketing = context('marketing');
  marketing.item = ctx.item;
  assert.equal(targets(marketing)[0], mark('handoff'));
  assert.match(ask(marketing, 'Can I approve this?').text, /Only Compliance/);
  assert.equal(targets(ctx)[0], mark('claim'));
  assert.match(ask(ctx,'Who owns this?').text, /Sam/);
  ctx.item.status = 'in_review';
  assert.match(practiceProgress(ctx), /Stage 3/);
  const before = JSON.stringify(ctx);
  assert.match(ask(ctx,'Why is approval blocked?').text, /1 open finding/);
  assert.equal(JSON.stringify(ctx), before);
  assert.ok(targets(ctx).includes(mark('finding-change')));
  assert.ok(!targets(ctx).includes(mark('approve')));
  ctx.ui.command = 'request_changes';
  assert.equal(targets(ctx)[0], 'textarea[name=note]');
  ctx.item.status = 'changes_requested';
  assert.match(practiceProgress(ctx), /Stage 4/);
  assert.equal(targets(marketing)[0], mark('revise'));
  ctx.ui.command = '';
  ctx.item.versions.push({number:2, findings:[]});
  ctx.item.status = 'in_review';
  assert.match(practiceProgress(ctx), /Stage 5/);
  assert.ok(targets(ctx).includes(mark('approve')));
  ctx.workspace.me.permissions = [];
  assert.match(ask(ctx, 'Why is approval blocked?').text, /lacks approval permission/);
  assert.ok(!targets(ctx).includes(mark('approve')));
  ctx.item.reviewer = 'other';
  assert.equal(plan(ctx).name, 'Reviewer assignment');
});

test('a placement stays held until release, and the tour finishes even with another sample control visible', () => {
  const ctx = context();
  const marketing = context('marketing');
  marketing.item = ctx.item;
  Object.assign(ctx.item, { status:'approved', decision:{version:1}, placement:{observations:[], followups:[]} });
  assert.match(practiceProgress(ctx), /Stage 6/);
  assert.equal(targets(ctx)[0], mark('placement'));
  ctx.screen = marketing.screen = 'placement';
  assert.equal(targets(ctx)[0], mark('sample-wrong'));
  const record = { stage:'awaiting_hold', owner:'compliance' };
  ctx.item.placement.observations.push({});
  ctx.item.placement.followups.push(record);
  assert.match(practiceProgress(ctx), /Stage 7/);
  assert.equal(plan(ctx).name, 'Place a hold');
  Object.assign(record,{ stage:'awaiting_correction', owner:'marketing', hold:{} });
  assert.ok(targets(ctx).includes(mark('handoff')));
  assert.equal(plan(marketing).name, 'Correct the placement');
  Object.assign(record,{ stage:'awaiting_verification', owner:'compliance' });
  assert.equal(targets(ctx)[0], mark('sample-match'));
  assert.ok(targets(marketing).includes(mark('handoff')));
  record.stage = 'ready_for_release';
  assert.match(ask(ctx, 'Why is the hold still active?').text, /still active/);
  assert.equal(plan(ctx).name, 'Release the hold');
  ctx.workspace.me.permissions = [];
  assert.equal(plan(ctx).name, 'Release permission required');
  assert.ok(!targets(ctx).some(t => t.includes('submit')));
  ctx.workspace.me.permissions = ['release'];
  record.closedAt = record.hold.releasedAt = '2026-12-28';
  ctx.ui.command = 'observe_placement';
  assert.equal(practiceProgress(ctx), 'Practice complete');
  assert.equal(plan(ctx).steps[0].title, 'Placement hold released');
  assert.ok(!targets(ctx).includes(mark('sample-wrong')));
  assert.match(ask(ctx,'Why is the hold still active?').text, /no open remediation/);
  ctx.screen = 'detail';
  assert.equal(targets(ctx)[0], mark('audit'));
});

test('team and import guidance respect permissions and follow the preview', () => {
  const ctx = {...context(), screen:'queue', item:null};
  assert.ok(!targets(ctx).includes(mark('team')));
  assert.ok(!targets(ctx).includes(mark('imports')));
  ctx.workspace.me.permissions.push('manage');
  assert.ok(targets(ctx).includes(mark('team')));
  const marketing = {...context('marketing'), screen:'imports', item:null};
  assert.equal(targets(marketing)[0], mark('workbook'));
  assert.ok(!targets(marketing).includes(mark('commit')));
  marketing.ui = {mapped:true, preview:true};
  assert.equal(targets(marketing).at(-1), mark('commit'));
});

test('only unresolved AI suggestions can be requested or block approval', async () => {
  const {pendingSuggestions} = await import('../src/shared.js');
  const ctx = context();
  ctx.item.status='in_review';
  const v = ctx.item.versions[0];
  v.findings=[];
  v.aiPreflight={findings:[{id:'a'},{id:'b'},{id:'c'}]};
  v.aiDispositions={a:{outcome:'dismissed'},b:{outcome:'verified'},c:{outcome:'accepted'}};
  assert.deepEqual(pendingSuggestions(v), [{id:'c'}]);
  assert.ok(targets(ctx).includes(mark('ai-disposition')));
  v.aiDispositions.c.outcome='verified';
  assert.equal(pendingSuggestions(v).length,0);
  assert.ok(targets(ctx).includes(mark('approve')));
});

import { changes } from '../src/modules/versions/diff.js';
import { accessUrl } from '../src/access.js';

test('comparison preserves exact copy even for Unicode, deletion and long replacements', () => {
  for (const [a,b] of [['$1,000.20\nAPR','\n$999.50 APR'],['offer 🟢',''],['','limited'],['Café ☕','Café ☕'],['a '.repeat(2000),'b '.repeat(2000)]]) {
    assert.deepEqual(changes(a,b).map(parts=>parts.map(p=>p.text).join('')), [a,b]);
  }
  const changed=changes('Pay $199 per month','Pay $299 per month');
  assert.deepEqual(changed.map(parts=>parts.filter(p=>p.changed).map(p=>p.text)),[['199'],['299']]);
});

test('handoff opens the placement with a credential-free link and limits intake shortcut to demo Marketing',()=>{
  const link=accessUrl('live','compliance',{workspaceId:'id',recordId:'campaign',view:'placement'});
  assert.equal(link,'/live/compliance?workspace=id&review=campaign&view=placement');
  assert.equal(accessUrl('live','marketing',{view:'intake'}),'/live/marketing');
  assert.equal(accessUrl('demo','marketing',{view:'intake'}),'/demo/marketing?view=intake');
  const ctx=context('marketing');
  ctx.screen='compare';
  ctx.item.status='resubmitted';
  assert.ok(targets(ctx).includes(mark('handoff')));
});

test('help answers rule management questions according to assigned permissions',()=>{
  const ctx=context();
  const q='How do I modify the rules?';
  assert.equal(classify(q).label,'rules');
  assert.match(ask(ctx,q).text,/lead/);
  ctx.workspace.me.permissions.push('rules');
  assert.equal(ask(ctx,q).target,mark('rules'));
  ctx.screen='rules';
  assert.ok(targets(ctx).includes(mark('create-rule')));
  ctx.ui.editor=true;
  assert.ok(targets(ctx).includes(mark('test-rule')));
  assert.ok(targets(ctx).includes(mark('publish-rule')));
});

test('rule entry points preserve the workspace and only apply to the Compliance role',()=>{
  assert.equal(accessUrl('demo','compliance',{workspaceId:'abc',view:'rules'}),'/demo/compliance?workspace=abc&view=rules');
  assert.equal(accessUrl('live','marketing',{view:'rules'}),'/live/marketing');
});
