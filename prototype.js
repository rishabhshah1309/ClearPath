'use strict';

const $ = selector => document.querySelector(selector);
const esc = (value = '') => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

const icons = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  queue: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h8"/>',
  link: '<path d="M10 13a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-2 2m2 5a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l2-2"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  back: '<path d="M20 12H5m6 6-6-6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  review: '<path d="M12 3 4 6v5c0 5 3 8 8 10 5-2 8-5 8-10V6z"/><path d="m8 12 3 3 5-6"/>',
  scan: '<path d="M8 4H4v4m12-4h4v4M4 16v4h4m8 0h4v-4M7 12h10"/>',
  reset: '<path d="M3 10a9 9 0 1 1 2 7m-2-7V4m0 6h6"/>',
  chat: '<path d="M20 11a7 7 0 0 1-7 7H8l-4 3v-6a7 7 0 0 1-1-4 7 7 0 0 1 7-7h3a7 7 0 0 1 7 7z"/>',
  compare: '<path d="M3 5h18v14H3zM12 5v14M6 10h3m6 0h3m-12 4h3m6 0h3"/>',
  flag: '<path d="M5 21V4m0 1c5-5 9 5 14 0v10c-5 5-9-5-14 0"/>'
};
const icon = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || ''}</svg>`;
const num = number => `<span class="marker" title="Module ${number}">${number}</span>`;
const button = (label, action, variant = 'primary', glyph = '') =>
  `<button type="button" class="button ${variant}" data-action="${action}">${glyph ? icon(glyph) : ''}${label}</button>`;

const modules = [
  { name: 'Structured intake', icon: 'file', view: 'intake', role: 'Marketing', key: 'Submission + asset version',
    detail: 'Capture the exact creative, product, channel, intended placement and evidence in one request.',
    handoff: 'A complete request passes to preflight. Missing fields stay with the submitter.' },
  { name: 'Review queue & routing', icon: 'queue', view: 'queue', role: 'Compliance lead', key: 'Queue state + reviewer',
    detail: 'Order incoming work by risk and due date. Show who has the next action.',
    handoff: 'A reviewer claims a submission. The queue distinguishes review work from revisions owed by marketing.' },
  { name: 'Compliance preflight', icon: 'scan', view: 'review', role: 'Marketing + compliance', key: 'Finding + rule reference',
    detail: 'Surface potential issues with the exact excerpt, an explanation and a source reference.',
    handoff: 'The reviewer receives the same version and findings the submitter saw.' },
  { name: 'Feedback & remediation', icon: 'chat', view: 'revise', role: 'Compliance + marketing', key: 'Change request',
    detail: 'Attach an actionable request to a specific excerpt and route the work back to the submitter.',
    handoff: 'The submitter sees the requested fix in context when creating the next version.' },
  { name: 'Version comparison', icon: 'compare', view: 'compare', role: 'Compliance reviewer', key: 'Version pair + linked feedback',
    detail: 'Compare the revised copy with the earlier submission and the original change request.',
    handoff: 'The reviewer can open the new preflight results or record a decision on the new version.' },
  { name: 'Decision & audit record', icon: 'review', view: 'records', role: 'Compliance reviewer', key: 'Decision + activity events',
    detail: 'Record the reviewer, rationale, time and exact copy or placement cleared for launch.',
    handoff: 'Marketing gets the approved version. Later changes can be reviewed alongside the original record.' },
  { name: 'Affiliate verification', icon: 'link', view: 'affiliate', role: 'Affiliate program owner', key: 'Placement observation + follow-up',
    detail: 'Compare observed copy at the partner placement with the approved copy.',
    handoff: 'A mismatch can create a linked follow-up, preserving the original approval.' }
];

const sample = {
  id: 'CP-101', title: 'Personal loan landing page', product: 'Personal loan', channel: 'Affiliate',
  partner: 'RateBridge', launch: '2027-01-14', url: 'https://ratebridge.example/clearpath-personal-loan',
  evidence: 'Personal loan offer summary · PL-104. Demo file provided by the pricing team.',
  copy: 'Payments from $199/month.\nFind your personal loan with ClearPath.\nWe may earn a commission if you apply through links on this page.'
};
const revisedCopy = 'Explore ClearPath personal loans.\nCheck which loan terms may be available to you.\nWe may earn a commission if you apply through links on this page.';
const defaultFeedback = 'Remove the monthly payment claim or provide the repayment terms and APR needed to substantiate it. Keep the partner disclosure with the offer.';
const ruleUrl = 'https://www.ecfr.gov/current/title-12/chapter-X/part-1026/subpart-C/section-1026.24#p-1026.24(d)';
const storageKey = 'clearpath-wireframe-v1';
const statuses = {
  queued: ['Ready for review', 'blue'], reviewing: ['In review', 'blue'], changes: ['Changes requested', 'amber'],
  revised: ['Revision ready', 'teal'], approved: ['Approved', 'teal'], rejected: ['Rejected', 'rose']
};

const stableQueue = [
  { ...sample },
  { ...sample, id: 'CP-102', title: 'Rewards card onboarding email', product: 'Credit card', channel: 'Email',
    launch: '2027-01-18', partner: '', url: '', evidence: 'Rewards card terms · CC-203.',
    copy: 'Earn rewards on eligible purchases with ClearPath. See your card terms for details.' },
  { ...sample, id: 'CP-103', title: 'Homebuyer prequalification guide', product: 'Mortgage', channel: 'Web',
    launch: '2027-01-20', partner: '', url: 'https://clearpath.example/homebuyers',
    evidence: 'Mortgage prequalification process · MP-018.',
    copy: 'Explore mortgage prequalification. It is an estimate based on the information you provide and does not guarantee loan approval.' }
];
const asCase = (draft, actor = 'Alex Rivera') => ({
  ...draft, status: 'queued', reviewer: '', versions: [{ copy: draft.copy, number: 1, by: actor }],
  feedback: null, decision: null, observation: null, followup: '', activity: [{ action: 'Submitted version 1', by: actor }]
});
const freshState = () => ({ active: sample.id, cases: stableQueue.map(draft => asCase(draft)), next: 104 });
function readState() {
  try { return JSON.parse(sessionStorage.getItem(storageKey)) || freshState(); }
  catch { return freshState(); }
}
let state = readState();
let draft = null;
let feedbackOpen = false;
let decisionMode = '';
let filter = 'all';
let toastTimer;
const item = () => state.cases.find(entry => entry.id === state.active) || state.cases[0];
const version = entry => entry.versions.at(-1);
const persist = () => { try { sessionStorage.setItem(storageKey, JSON.stringify(state)); } catch {} };
const record = (entry, action, by) => entry.activity.push({ action, by, at: new Date().toISOString() });
const currentView = () => location.hash.slice(1) || 'queue';
const showDate = date => date ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(new Date(date + 'T12:00:00')) : '—';
const statusBadge = entry => `<span class="badge ${statuses[entry.status][1]}">${statuses[entry.status][0]}</span>`;
const text = value => `<div class="copy">${esc(value)}</div>`;
const label = (title, value) => `<div><dt>${title}</dt><dd>${esc(value || '—')}</dd></div>`;

function move(view) {
  if (currentView() === view) render();
  else location.hash = view;
}
function notify(message) {
  const toast = $('#notice');
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3600);
}
function findings(entry, copy) {
  const result = [];
  const payment = copy.match(/\$[\d,]+(?:\.\d+)?\s*(?:\/\s*month|per month|a month|monthly)/i);
  if (entry.product !== 'Credit card' && payment) result.push({
    excerpt: payment[0], title: 'Advertised payment amount', summary: 'Verify the repayment terms and annual percentage rate that accompany the payment claim.',
    source: 'Regulation Z · 12 CFR § 1026.24(d)', url: ruleUrl
  });
  if (entry.channel === 'Affiliate' && !/\b(?:we may earn|we earn|we may receive|we receive)\s+(?:a\s+)?(?:commission|compensation)/i.test(copy)) result.push({
    excerpt: '', title: 'Affiliate disclosure needs review', summary: 'Confirm the partner’s compensation arrangement and whether the placement clearly discloses it.',
    source: 'FTC Endorsement Guides', url: 'https://www.ftc.gov/business-guidance/resources/ftcs-endorsement-guides-what-people-are-asking'
  });
  return result;
}
function intro(kicker, title, detail, actions = '') {
  return `<header class="intro"><div><div class="eyebrow">${kicker}</div><h1>${esc(title)}</h1><p>${esc(detail)}</p></div><div class="intro-actions">${actions}</div></header>`;
}
function panel(title, contents, marker = '') {
  return `<section class="panel"><div class="panel-head"><h2>${marker}${title}</h2></div><div class="panel-body">${contents}</div></section>`;
}
function back(view, labelText) {
  return `<a class="back" href="#${view}">${icon('back')}${labelText}</a>`;
}
function findingList(entry, copy) {
  const results = findings(entry, copy);
  if (!results.length) return `<div class="notice-box clear">${icon('check')}<div><strong>No issues flagged by sample checks</strong><p>Verify the full placement and supporting offer before approval.</p></div></div>`;
  return results.map(finding => `<article class="notice-box warn">${icon('flag')}<div><strong>${esc(finding.title)}</strong>
    ${finding.excerpt ? `<blockquote>${esc(finding.excerpt)}</blockquote>` : ''}<p>${esc(finding.summary)}</p>
    <a class="source" href="${finding.url}" target="_blank" rel="noopener noreferrer">${esc(finding.source)} ↗</a></div></article>`).join('');
}
function queue() {
  const counts = [
    ['Ready for review', state.cases.filter(entry => ['queued', 'revised'].includes(entry.status)).length, 'queue'],
    ['In review', state.cases.filter(entry => entry.status === 'reviewing').length, 'clock'],
    ['Waiting on marketing', state.cases.filter(entry => entry.status === 'changes').length, 'chat'],
    ['Approved', state.cases.filter(entry => entry.status === 'approved').length, 'check']
  ];
  const rows = state.cases.filter(entry => filter === 'all' || entry.status === filter || (filter === 'queued' && entry.status === 'revised'));
  return intro('WORKSPACE', 'Review queue', 'Prioritize creative by status, launch date, and next owner.', button('New submission', 'new', 'primary', 'plus')) +
    `<section class="stats" aria-label="Queue totals">${counts.map(([title, value, glyph]) => `<div class="stat"><span class="stat-icon">${icon(glyph)}</span><div><strong>${value}</strong><span>${title}</span></div></div>`).join('')}</section>
    <section class="panel"><div class="panel-head queue-head"><h2>${num(2)} Submissions</h2><label class="filter"><span>Status</span><select id="queue-filter">
      <option value="all">All statuses</option>${Object.entries(statuses).filter(([value]) => value !== 'revised').map(([value, info]) => `<option value="${value}" ${filter === value ? 'selected' : ''}>${info[0]}</option>`).join('')}
    </select></label></div>
    <div class="table-wrap"><table><thead><tr><th scope="col">Creative</th><th scope="col">Product</th><th scope="col">Status</th><th scope="col">Next owner</th><th scope="col">Launch</th></tr></thead><tbody>
    ${rows.map(entry => `<tr><td><button class="record-link" type="button" data-action="open:${entry.id}">${esc(entry.title)}${icon('arrow')}</button><small>${entry.id} · ${esc(entry.partner || entry.channel)}</small></td>
      <td>${esc(entry.product)}</td><td>${statusBadge(entry)}</td><td>${entry.status === 'changes' ? 'Marketing' : ['rejected', 'approved'].includes(entry.status) ? '—' : esc(entry.reviewer || 'Unassigned')}</td><td>${showDate(entry.launch)}</td></tr>`).join('') ||
      '<tr><td colspan="5" class="empty-row">No submissions with this status.</td></tr>'}</tbody></table></div></section>
    <aside class="demo-callout"><span class="callout-icon">${icon('file')}</span><div><strong>Try the affiliate review</strong><p>Open the sample submission to review a payment claim, hand it back for revision, and check the approved placement.</p></div>${button('Open sample', 'open:CP-101', 'secondary', 'arrow')}</aside>`;
}
function field(title, name, value, opts = {}) {
  const attrs = `name="${name}" ${opts.required ? 'required' : ''}`;
  if (opts.choices) return `<label>${title}<select ${attrs}>${opts.choices.map(option => `<option ${option === value ? 'selected' : ''}>${esc(option)}</option>`).join('')}</select></label>`;
  if (opts.area) return `<label>${title}<textarea ${attrs} rows="${opts.area}" maxlength="3500">${esc(value)}</textarea></label>`;
  return `<label>${title}<input ${attrs} type="${opts.type || 'text'}" value="${esc(value)}" maxlength="260"></label>`;
}
function intake() {
  const source = draft || {};
  return back('queue', 'Review queue') + intro('MARKETING SUBMISSION', 'New submission', 'Send the creative and the evidence a reviewer needs to evaluate it.', button('Use sample draft', 'sample', 'secondary')) +
    `<form id="intake-form" class="form-stack">
      ${panel('Submission details', `<div class="fields">
      ${field('Creative title', 'title', source.title, { required: true })}
      ${field('Target launch', 'launch', source.launch, { type: 'date', required: true })}
      ${field('Product', 'product', source.product || 'Personal loan', { choices: ['Personal loan', 'Credit card', 'Mortgage'] })}
      ${field('Channel', 'channel', source.channel || 'Affiliate', { choices: ['Affiliate', 'Email', 'Web', 'Paid social'] })}
      ${field('Affiliate partner', 'partner', source.partner)}
      ${field('Placement URL', 'url', source.url, { type: 'url' })}</div>`, num(1))}
      ${panel('Creative and evidence', `<div class="fields stack">${field('Exact copy', 'copy', source.copy, { required: true, area: 6 })}
      ${field('Offer terms or supporting evidence', 'evidence', source.evidence, { required: true, area: 3 })}</div>`)}
      <div class="form-footer"><p id="form-error" role="alert"></p><button class="button primary" type="submit">${icon('scan')} Run preflight</button></div>
    </form>`;
}
function preflight() {
  if (!draft) return empty('Draft preflight', 'Enter the creative and offer evidence to run the sample checks.', 'new', 'New submission');
  return back('intake', 'Edit draft') + intro('MARKETING SUBMISSION', 'Draft preflight', 'Review flagged claims before submitting to compliance.', button('Submit for review', 'submit', 'primary', 'arrow')) +
    `<div class="detail-grid">${panel('Creative preview', `<h3>${esc(draft.title)}</h3>${text(draft.copy)}`)}
    ${panel('Preflight findings', findingList(draft, draft.copy), num(3))}</div>`;
}
function detail(entry) {
  const current = version(entry);
  const flags = findings(entry, current.copy);
  const locked = ['approved', 'rejected'].includes(entry.status);
  const actions = entry.status === 'changes' ? button('Continue as marketing', 'to-revise', 'primary', 'arrow')
    : locked ? button('View decision', 'to-records', 'primary', 'arrow')
    : entry.status === 'queued' ? button('Start review', 'claim', 'primary', 'review')
    : `${entry.versions.length > 1 ? button('Compare versions', 'to-compare', 'secondary', 'compare') : ''}${button('Request changes', 'feedback', 'secondary', 'chat')}${button('Record decision', 'decision', 'primary', 'review')}`;
  const request = entry.feedback ? panel('Change request', `<p>${esc(entry.feedback.message)}</p>${entry.feedback.quote ? `<blockquote>${esc(entry.feedback.quote)}</blockquote>` : ''}<small>Sent by Morgan Lee on version ${entry.feedback.version}</small>`, num(4)) : '';
  return back('queue', 'Review queue') + intro(`${entry.id} <span class="crumb-dot">/</span> REVIEW`, entry.title, `${entry.product} · ${entry.partner || entry.channel} · Version ${current.number}`, actions) +
    `<div class="meta-band">${statusBadge(entry)}<span>${icon('clock')} Launch ${showDate(entry.launch)}</span><span>Reviewer: ${esc(entry.reviewer || 'Unassigned')}</span></div>` +
    (entry.status === 'revised' ? `<div class="notice-box clear revision-banner">${icon('compare')}<div><strong>A revision is ready</strong><p>Use Compare versions to check what changed against your request.</p></div></div>` : '') +
    `<div class="detail-grid"><div class="column">${panel('Submitted creative', text(current.copy) + `<dl class="facts">${label('Placement', entry.url)}${label('Supporting evidence', entry.evidence)}</dl>`)}
    ${request}</div><div class="column">${panel('Preflight findings', `<div class="finding-count">${flags.length} ${flags.length === 1 ? 'finding' : 'findings'} · Version ${current.number}</div>` + findingList(entry, current.copy), num(3))}
    ${feedbackOpen ? feedbackForm(entry) : ''}${decisionMode ? decisionForm(entry) : ''}</div></div>`;
}
function feedbackForm(entry) {
  const quote = findings(entry, version(entry).copy)[0]?.excerpt || '';
  const feedback = entry.id === sample.id && version(entry).number === 1 ? defaultFeedback : '';
  return panel('Request changes', `<form id="feedback-form" class="fields stack">${field('Copy excerpt', 'quote', quote)}
    ${field('Requested change', 'message', feedback, { required: true, area: 4 })}
    <div class="form-actions">${button('Cancel', 'cancel', 'secondary')}<button class="button primary" type="submit">Send to marketing</button></div></form>`, num(4));
}
function decisionForm(entry) {
  const mode = decisionMode === 'reject' ? 'Reject version' : 'Approve version';
  return panel('Record decision', `<form id="decision-form" class="fields stack">
    <label>Decision<select name="outcome" id="decision-outcome"><option value="approve" ${decisionMode === 'approve' ? 'selected' : ''}>Approve version</option>
    <option value="reject" ${decisionMode === 'reject' ? 'selected' : ''}>Reject version</option></select></label>
    ${field('Reviewer rationale', 'rationale', '', { required: true, area: 3 })}
    ${decisionMode === 'approve' ? '<label class="check-field"><input type="checkbox" required> I reviewed the creative, supporting evidence and placement for this version.</label>' : ''}
    <div class="form-actions">${button('Cancel', 'cancel', 'secondary')}<button type="submit" class="button primary">${mode} ${version(entry).number}</button></div></form>`, num(6));
}
function revise(entry) {
  if (entry.status !== 'changes') return empty('Revise creative', 'Open a submission and request changes to see the marketing handoff.', 'to-review', 'Open submission');
  return back('review', 'Submission') + intro('MARKETING REVISION', 'Revise creative', 'Address the review request and send a new version to compliance.', entry.id === sample.id ? button('Use sample revision', 'revise-sample', 'secondary') : '') +
    `<div class="detail-grid">${panel('Creative revision', `<form id="revision-form" class="fields stack">
    ${field('Revised copy', 'copy', version(entry).copy, { required: true, area: 9 })}<p id="form-error" role="alert"></p>
    <button type="submit" class="button primary">${icon('arrow')} Resubmit version ${version(entry).number + 1}</button></form>`, num(5))}
    ${panel('Open change request', `<p>${esc(entry.feedback.message)}</p>${entry.feedback.quote ? `<blockquote>${esc(entry.feedback.quote)}</blockquote>` : ''}<small>Morgan Lee · Version ${entry.feedback.version}</small>`, num(4))}</div>`;
}
function compare(entry) {
  if (entry.versions.length < 2) return empty('Compare versions', 'Submit a revision to compare the creative with its previous version.', 'to-review', 'Open submission');
  const previous = entry.versions.at(-2);
  const current = version(entry);
  const highlight = (left, right, style) => left.split('\n').map(line =>
    `<div class="diff-line ${right.split('\n').includes(line) ? '' : style}">${esc(line)}</div>`).join('');
  return back('review', 'Submission') + intro('COMPLIANCE REVIEW', 'Compare versions', entry.title, button('Return to review', 'to-review', 'primary', 'arrow')) +
    `<div class="compare-grid">${panel('Version ' + previous.number, highlight(previous.copy, current.copy, 'removed'), num(5))}
      ${panel('Version ' + current.number, highlight(current.copy, previous.copy, 'added'))}</div>
    <div class="detail-grid spaced">${panel('Prior change request', `<p>${esc(entry.feedback?.message || 'No change request on record.')}</p>`, num(4))}
      ${panel('Current preflight', findingList(entry, current.copy), num(3))}</div>`;
}
function records(entry) {
  const decisions = state.cases.filter(record => record.decision);
  if (!decisions.length) return empty('Decision records', 'Approved and rejected versions will appear here with reviewer rationale and activity.', 'to-review', 'Open submission');
  const selected = entry.decision ? entry : decisions[0];
  const decision = selected.decision;
  const approved = decision.outcome === 'approved';
  return intro('RECORDS', 'Decision records', 'Find the exact version, rationale, and placement for each decision.', approved && selected.channel === 'Affiliate' ? button('Verify affiliate placement', 'verify:' + selected.id, 'primary', 'link') : '') +
    `<div class="record-tabs" aria-label="Decision records">${decisions.map(record => button(esc(record.title), 'record:' + record.id, selected.id === record.id ? 'selected' : 'secondary')).join('')}</div>
    <div class="detail-grid">${panel('Version ' + decision.version + ' · ' + (approved ? 'Approved' : 'Rejected'), `<h3>${esc(selected.title)}</h3>
      ${text(selected.versions.find(saved => saved.number === decision.version).copy)}
      <dl class="facts">${label('Reviewer', decision.by)}${label('Recorded', new Date(decision.at).toLocaleString())}
      ${label('Rationale', decision.rationale)}${label('Placement', selected.url)}${label('Supporting evidence', selected.evidence)}</dl>`, num(6))}
    ${panel('Activity', `<ol class="activity">${[...selected.activity].reverse().map(event =>
      `<li><strong>${esc(event.action)}</strong><span>${esc(event.by)}${event.at ? ' · ' + esc(new Date(event.at).toLocaleString()) : ''}</span></li>`).join('')}</ol>`)}</div>`;
}
function affiliate(entry) {
  const eligible = state.cases.filter(record => record.decision?.outcome === 'approved' && record.channel === 'Affiliate');
  if (!eligible.length) return empty('Affiliate verification', 'Approve an affiliate submission to compare its approved copy with what the partner published.', 'to-review', 'Open submission');
  const selected = eligible.find(record => record.id === entry.id) || eligible[0];
  const snapshot = selected.versions.find(saved => saved.number === selected.decision.version);
  const observation = selected.observation;
  return intro('PARTNER OVERSIGHT', 'Affiliate verification', `${selected.partner} · ${selected.title}`, button('Use sample live copy', 'placement-sample', 'secondary')) +
    `<div class="detail-grid">${panel('Approved copy · Version ' + snapshot.number, text(snapshot.copy) + `<dl class="facts">${label('Approved placement', selected.url)}</dl>`)}
    ${panel('Observed placement', `<form id="placement-form" data-id="${selected.id}" class="fields stack">
    ${field('Live URL', 'url', observation?.url || selected.url, { required: true, type: 'url' })}
    ${field('Observed copy', 'copy', observation?.copy, { required: true, area: 6 })}
    <button type="submit" class="button primary">${icon('compare')} Compare with approved</button></form>`, num(7))}</div>` +
    (observation ? `<div class="notice-box ${observation.matches ? 'clear' : 'warn'} spaced" role="status">${icon(observation.matches ? 'check' : 'flag')}<div><strong>${observation.matches ? 'Copy matches the approved version' : 'Live copy differs from the approved version'}</strong>
    <p>${selected.followup ? esc(selected.followup) + ' opened and linked to this decision.' : 'Observation recorded in the decision activity.'}</p>
    ${observation.matches || selected.followup ? '' : button('Open follow-up', 'followup:' + selected.id, 'secondary')}</div></div>` : '');
}
function empty(title, detailText, action, actionLabel) {
  return intro('WORKSPACE', title, detailText) + panel('Next step', button(actionLabel, action, 'primary', 'arrow'));
}
function moduleMap() {
  return intro('PRODUCT BLUEPRINT', 'Module map', 'Seven building blocks connected by one submission and its version history.', button('Try the review flow', 'open:CP-101', 'primary', 'arrow')) +
    `<div class="module-flow" aria-label="Workflow order">
      <span>Intake</span>${icon('arrow')}<span>Check</span>${icon('arrow')}<span>Route</span>${icon('arrow')}<span>Revise</span>${icon('arrow')}<span>Approve</span>${icon('arrow')}<span>Verify</span>
    </div>
    <div class="modules">${modules.map((module, index) => `<article class="panel module-card"><div class="module-heading">${num(index + 1)}${icon(module.icon)}</div><h2>${module.name}</h2><p>${module.detail}</p>
      <dl class="facts">${label('Primary user', module.role)}${label('Shared record', module.key)}</dl><p class="handoff">${module.handoff}</p>
      <a class="module-link" href="#${module.view}">Open screen ${icon('arrow')}</a></article>`).join('')}</div>`;
}

const navLinks = [
  ['queue', 'Review queue', 'queue'], ['records', 'Decision records', 'review'],
  ['affiliate', 'Affiliate verification', 'link'], ['modules', 'Module map', 'grid']
];
const views = { queue, intake, preflight, review: detail, revise, compare, records, affiliate, modules: moduleMap };
function render() {
  const key = currentView();
  const activeView = Object.hasOwn(views, key) ? key : 'queue';
  const persona = ['intake', 'preflight', 'revise'].includes(activeView) ? ['AR', 'Alex Rivera', 'Marketing submitter'] : ['ML', 'Morgan Lee', 'Compliance reviewer'];
  $('#top').innerHTML = `<div class="brand-area"><a href="#queue" class="brand" aria-label="ClearPath review queue"><span class="brand-mark">${icon('review')}</span>ClearPath<span class="brand-light"> Financial</span></a><span class="brand-separator"></span><span class="brand-context">Marketing Compliance</span></div>
    <div class="top-right"><span class="prototype-badge">WIREFRAME</span><span class="avatar">${persona[0]}</span><span class="persona"><strong>${persona[1]}</strong><small>${persona[2]}</small></span></div>`;
  const navActive = ['review', 'compare', 'revise'].includes(activeView) ? 'queue' : activeView;
  $('#sidebar').innerHTML = `<nav aria-label="Workspace"><div class="eyebrow side-label">WORKSPACE</div>
    ${navLinks.map(([view, name, glyph]) => `<a href="#${view}" ${navActive === view ? 'aria-current="page"' : ''}>${icon(glyph)}${name}</a>`).join('')}</nav>
    <div class="sidebar-bottom"><small>Fictional demo data</small>${button('Reset demo', 'reset', 'bare', 'reset')}</div>`;
  $('#main').innerHTML = views[activeView](item());
}

document.addEventListener('click', event => {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const [action, id] = target.dataset.action.split(':');
  const entry = item();
  if (id && state.cases.some(record => record.id === id)) { state.active = id; persist(); }
  if (action === 'open') { feedbackOpen = false; decisionMode = ''; move('review'); }
  if (action === 'new') { draft = null; move('intake'); }
  if (action === 'sample') { draft = { ...sample }; render(); $('#intake-form [name=title]').focus(); }
  if (action === 'submit' && draft) {
    const newEntry = asCase({ ...draft, id: 'CP-' + state.next++ });
    state.cases.unshift(newEntry);
    state.active = newEntry.id;
    draft = null;
    persist();
    filter = 'all';
    move('queue');
    notify('Submission added to the review queue.');
  }
  if (action === 'claim' && entry.status === 'queued') {
    entry.status = 'reviewing';
    entry.reviewer = 'Morgan Lee';
    record(entry, 'Review started', entry.reviewer);
    persist();
    render();
    notify('Assigned to Morgan Lee.');
  }
  if (action === 'feedback') { feedbackOpen = true; decisionMode = ''; render(); $('#feedback-form textarea').focus(); }
  if (action === 'decision') { decisionMode = 'approve'; feedbackOpen = false; render(); $('#decision-form select').focus(); }
  if (action === 'cancel') { feedbackOpen = false; decisionMode = ''; render(); }
  if (action === 'to-review') move('review');
  if (action === 'to-compare') move('compare');
  if (action === 'to-revise') move('revise');
  if (action === 'to-records' || action === 'record') move('records');
  if (action === 'verify') move('affiliate');
  if (action === 'revise-sample') { $('#revision-form textarea').value = revisedCopy; $('#revision-form textarea').focus(); }
  if (action === 'placement-sample') { $('#placement-form textarea').value = sample.copy; $('#placement-form textarea').focus(); }
  if (action === 'followup') {
    const selected = item();
    if (selected.observation && !selected.observation.matches && !selected.followup) {
      selected.followup = 'Follow-up ' + selected.id + '-F1';
      record(selected, selected.followup + ' created', 'Morgan Lee');
      persist();
      render();
      notify('Follow-up linked to the approval record.');
    }
  }
  if (action === 'reset') {
    state = freshState(); draft = null; feedbackOpen = false; decisionMode = ''; filter = 'all';
    persist(); move('queue'); notify('Demo restored to its starting state.');
  }
});

document.addEventListener('change', event => {
  if (event.target.id === 'queue-filter') { filter = event.target.value; render(); $('#queue-filter').focus(); }
  if (event.target.id === 'decision-outcome') {
    const rationale = $('#decision-form textarea').value;
    decisionMode = event.target.value;
    render();
    $('#decision-form textarea').value = rationale;
    $('#decision-outcome').focus();
  }
});

document.addEventListener('submit', event => {
  const form = event.target;
  if (!form.id.endsWith('-form')) return;
  event.preventDefault();
  const data = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, String(value).trim()]));
  const entry = item();
  if (form.id === 'intake-form') {
    if (!data.title || !data.copy || !data.evidence || (data.channel === 'Affiliate' && (!data.partner || !data.url))) {
      $('#form-error').textContent = 'Add the title, exact copy, and evidence. Affiliate submissions also need a partner and placement URL.';
      return;
    }
    draft = data;
    move('preflight');
  }
  if (form.id === 'feedback-form' && ['reviewing', 'revised'].includes(entry.status) && data.message) {
    entry.feedback = { message: data.message, quote: data.quote, version: version(entry).number };
    entry.status = 'changes';
    record(entry, 'Changes requested on version ' + version(entry).number, 'Morgan Lee');
    feedbackOpen = false;
    persist();
    render();
    notify('Change request sent to marketing.');
  }
  if (form.id === 'revision-form' && entry.status === 'changes') {
    if (!data.copy || data.copy === version(entry).copy) {
      $('#form-error').textContent = 'Update the creative before resubmitting.';
      return;
    }
    entry.versions.push({ copy: data.copy, number: version(entry).number + 1, by: 'Alex Rivera' });
    entry.status = 'revised';
    record(entry, 'Resubmitted version ' + version(entry).number, 'Alex Rivera');
    persist();
    move('compare');
    notify('Revision returned to compliance.');
  }
  if (form.id === 'decision-form' && ['reviewing', 'revised'].includes(entry.status) && data.rationale) {
    const outcome = data.outcome === 'approve' ? 'approved' : 'rejected';
    entry.decision = { outcome, rationale: data.rationale, by: 'Morgan Lee', version: version(entry).number, at: new Date().toISOString() };
    entry.status = outcome;
    record(entry, (outcome === 'approved' ? 'Approved' : 'Rejected') + ' version ' + version(entry).number, 'Morgan Lee');
    decisionMode = '';
    persist();
    move('records');
    notify('Decision saved to the record.');
  }
  if (form.id === 'placement-form' && data.copy && data.url) {
    const selected = state.cases.find(record => record.id === form.dataset.id);
    if (!selected || selected.decision?.outcome !== 'approved') return;
    const normalize = value => value.replace(/\s+/g, ' ').trim();
    const approved = selected.versions.find(saved => saved.number === selected.decision.version);
    const matches = normalize(approved.copy) === normalize(data.copy);
    selected.observation = { ...data, matches };
    record(selected, matches ? 'Affiliate copy matched version ' + approved.number : 'Affiliate copy differed from version ' + approved.number, 'Morgan Lee');
    persist();
    render();
  }
});

window.addEventListener('hashchange', () => {
  feedbackOpen = false;
  decisionMode = '';
  render();
  $('#main').focus({ preventScroll: true });
  window.scrollTo(0, 0);
});
render();
