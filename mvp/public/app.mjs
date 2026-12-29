const $ = selector => document.querySelector(selector);
const esc = (value = '') => String(value).replace(/[&<>"']/g, token => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[token]));
const icons = {
  shield: '<path d="M12 3 4 6v5c0 5 3 8 8 10 5-2 8-5 8-10V6z"/><path d="m8 12 3 3 5-6"/>',
  queue: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h8"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  back: '<path d="M20 12H5m6 6-6-6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  chat: '<path d="M20 11a7 7 0 0 1-7 7H8l-4 3v-6a7 7 0 0 1-1-4 7 7 0 0 1 7-7h3a7 7 0 0 1 7 7z"/>',
  compare: '<path d="M3 5h18v14H3zM12 5v14M6 10h3m6 0h3m-12 4h3m6 0h3"/>',
  refresh: '<path d="M3 10a9 9 0 1 1 2 7m-2-7V4m0 6h6"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6c0-1-1-2-2-2H6C5 4 4 5 4 6v8c0 1 1 2 2 2h2"/>',
  flag: '<path d="M5 21V4m0 1c5-5 9 5 14 0v10c-5 5-9-5-14 0"/>'
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
const button = (label, action, glyph, variant = 'primary') =>
  `<button type="button" class="button ${variant}" data-action="${action}">${glyph ? icon(glyph) : ''}${label}</button>`;
const roleNames = { marketing: 'Marketing', compliance: 'Compliance' };
const statusInfo = {
  submitted: ['Ready for review', 'blue'], in_review: ['In review', 'blue'], changes_requested: ['Changes requested', 'amber'],
  resubmitted: ['Revision ready', 'teal'], approved: ['Approved', 'teal']
};
const headers = {
  submitted: 'Compliance', in_review: 'Compliance', changes_requested: 'Marketing', resubmitted: 'Compliance', approved: 'Complete'
};
const sampleCopy = 'Payments from $199/month.\nExplore personal loans with ClearPath.\nWe may earn a commission if you apply through links on this page.';
const sampleRevision = 'Explore personal loans with ClearPath.\nCheck which loan terms may be available to you.\nWe may earn a commission if you apply through links on this page.';
const sampleEvidence = 'Demo offer brief PL-104. Pricing has approved general eligibility copy. Verify any payment amount against the complete repayment terms before use.';
const TOKEN_KEY = 'clearpath-core-session-v1';
const PAIRS_KEY = 'clearpath-core-launcher-v1';
const readSession = key => { try { return sessionStorage.getItem(key); } catch { return null; } };
function writeSession(key, value) {
  try { if (value == null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, value); } catch {}
}

let token = readSession(TOKEN_KEY);
let links = null;
try { links = JSON.parse(readSession(PAIRS_KEY)); } catch {}
const joined = new URLSearchParams(location.hash.slice(1)).get('session');
if (joined) {
  token = joined;
  writeSession(TOKEN_KEY, token);
  history.replaceState(null, '', location.pathname + location.search);
}

let model = null;
let screen = 'queue';
let selected = '';
let formMode = '';
let filter = 'all';
let busy = false;
let refreshing = false;
let pendingMutation = null;
let landingError = '';
let toastTimer;

const current = () => model?.submissions.find(item => item.id === selected);
const latest = item => item.versions.at(-1);
const status = item => `<span class="badge ${statusInfo[item.status][1]}">${statusInfo[item.status][0]}</span>`;
const day = date => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(new Date(date + 'T12:00:00'));
const timestamp = date => new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(date));
const showCopy = copy => `<div class="copy">${esc(copy)}</div>`;
const term = (label, value) => `<div><dt>${label}</dt><dd>${esc(value || '—')}</dd></div>`;
const heading = (kicker, title, detail, actions = '') =>
  `<header class="intro"><div><div class="eyebrow">${kicker}</div><h1>${esc(title)}</h1><p>${esc(detail)}</p></div><div class="intro-actions">${actions}</div></header>`;
const panel = (title, content) => `<section class="panel"><div class="panel-head"><h2>${title}</h2></div><div class="panel-body">${content}</div></section>`;
const back = label => `<button type="button" data-action="back" class="back">${icon('back')}${label}</button>`;
function flash(message) {
  const notice = $('#notice');
  notice.textContent = message;
  notice.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { notice.hidden = true; }, 3900);
}

async function request(method, body) {
  const headers = { accept: 'application/json' };
  if (token) headers.authorization = 'Bearer ' + token;
  if (body) headers['content-type'] = 'application/json';
  const response = await fetch('/api/workspace', { method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || 'The workspace did not respond. Try again.');
    error.status = response.status;
    throw error;
  }
  return data;
}

function sessionLink(role) {
  return location.origin + location.pathname + '#session=' + encodeURIComponent(links[role]);
}

function landing() {
  const options = links ? `<div class="role-grid">${Object.entries(roleNames).map(([role, label]) => `
    <article class="panel role-card"><span class="callout-icon">${icon(role === 'marketing' ? 'file' : 'shield')}</span>
    <h2>${label} session</h2><p>${role === 'marketing' ? 'Submit creative and respond to review feedback.' : 'Claim the review, request changes, and approve the final version.'}</p>
    <div class="form-actions"><a class="button primary" target="_blank" rel="noopener noreferrer" href="${esc(sessionLink(role))}">Open ${label.toLowerCase()} ${icon('arrow')}</a>
    ${button('Copy link', 'copy:' + role, 'copy', 'secondary')}</div></article>`).join('')}</div>
    <p class="link-note">Both links open the same workspace. Open them in separate tabs or browsers. Each link grants access for its named role and expires after seven days.</p>` : '';
  return `<div class="landing"><section class="hero">
    <div class="eyebrow">CLEARPATH FINANCIAL</div>
    <h1>Marketing compliance review</h1>
    <p>Send a creative to compliance, revise it against the reviewer’s feedback, and approve the exact version that will go live.</p>
    ${links ? `<div class="hero-actions">${button('Create another workspace', 'create', 'plus', 'secondary')}</div>`
      : `<div class="hero-actions">${button('Create demo workspace', 'create', 'plus')}</div>`}
    ${landingError ? `<p class="landing-error" role="alert">${esc(landingError)}</p>` : ''}
    </section>${options}
    <section class="how" aria-label="Review workflow">${[['file','Submit','Marketing adds creative and offer evidence.'],['chat','Review','Compliance sends a change request.'],['compare','Revise','Marketing submits a new version.'],['check','Approve','Compliance approves the exact version.']].map(([glyph,title,detail]) => `
      <div>${icon(glyph)}<h2>${title}</h2><p>${detail}</p></div>`).join('')}</section>
    <p class="link-note">This assessment workspace is for fictional campaign content.</p>
    </div>`;
}
function queue() {
  const role = model.role;
  const available = model.submissions.filter(item => filter === 'all' || item.status === filter);
  const metrics = [
    ['Ready for review', model.submissions.filter(item => ['submitted', 'resubmitted'].includes(item.status)).length, 'queue'],
    ['In review', model.submissions.filter(item => item.status === 'in_review').length, 'clock'],
    ['Waiting on marketing', model.submissions.filter(item => item.status === 'changes_requested').length, 'chat'],
    ['Approved', model.submissions.filter(item => item.status === 'approved').length, 'check']
  ];
  return heading('SHARED WORKSPACE', role === 'marketing' ? 'My submissions' : 'Review queue',
    role === 'marketing' ? 'Submit creative and track what needs your attention.' : 'Track incoming creative, revisions, and decisions.',
    button('Refresh', 'refresh', 'refresh', 'secondary') + (role === 'marketing' ? button('New submission', 'intake', 'plus') : '')) +
    `<section class="stats" aria-label="Queue totals">${metrics.map(([label, value, glyph]) =>
      `<article class="stat"><span class="stat-icon">${icon(glyph)}</span><div><strong>${value}</strong><span>${label}</span></div></article>`).join('')}</section>
      <section class="panel"><div class="panel-head queue-head"><h2>Submissions</h2><label class="filter">Status <select id="filter">
      <option value="all">All statuses</option>${Object.entries(statusInfo).map(([key, [label]]) => `<option value="${key}" ${filter === key ? 'selected' : ''}>${label}</option>`).join('')}
      </select></label></div>${available.length ? `<div class="table-wrap"><table><thead><tr>
      <th scope="col">Creative</th><th scope="col">Product</th><th scope="col">Status</th><th scope="col">Next owner</th><th scope="col">Launch</th>
      </tr></thead><tbody>${available.map(item => `<tr>
      <td><button type="button" class="record-link" data-action="open:${item.id}">${esc(item.title)}${icon('arrow')}</button>
      <small>${item.reference} · ${esc(item.partner || item.channel)} · v${latest(item).number}</small></td>
      <td>${esc(item.product)}</td><td>${status(item)}</td><td>${headers[item.status]}</td><td>${day(item.launch)}</td>
      </tr>`).join('')}</tbody></table></div>` : `<div class="empty"><span class="callout-icon">${icon('queue')}</span>
      <strong>${model.submissions.length ? 'No submissions with this status' : 'No submissions yet'}</strong>
      <p>${role === 'marketing' ? 'New creative and compliance feedback will appear here.' : 'Creative appears here after marketing submits it.'}</p></div>`}</section>`;
}
function field(label, name, value = '', opts = {}) {
  const required = opts.required ? 'required' : '';
  if (opts.options) return `<label>${label}<select name="${name}" ${required}>${opts.options.map(option =>
    `<option value="${esc(option)}" ${option === value ? 'selected' : ''}>${esc(option)}</option>`).join('')}</select></label>`;
  if (opts.rows) return `<label>${label}<textarea name="${name}" ${required} rows="${opts.rows}" maxlength="${opts.limit || 1600}">${esc(value)}</textarea></label>`;
  return `<label>${label}<input name="${name}" type="${opts.type || 'text'}" value="${esc(value)}" ${required} maxlength="${opts.limit || 140}"></label>`;
}
function actionRow(label, glyph = 'arrow') {
  return `<div class="form-end"><p class="form-error" role="alert"></p><button class="button primary" type="submit">${icon(glyph)}${label}</button></div>`;
}
function intake() {
  return back('My submissions') + heading('INTAKE', 'New submission', 'Send the creative, launch details, and evidence needed for review.',
    button('Use sample creative', 'sample', 'copy', 'secondary')) +
    `<form id="intake-form" class="form-stack" data-command="submit">${panel('Submission details', `<div class="fields">
      ${field('Creative title', 'title', '', { required: true })}
      ${field('Target launch date', 'launch', '', { type: 'date', required: true })}
      ${field('Product', 'product', 'Personal loan', { options: ['Personal loan', 'Credit card', 'Mortgage'] })}
      ${field('Channel', 'channel', 'Affiliate', { options: ['Affiliate', 'Email', 'Web', 'Paid social'] })}
      ${field('Affiliate partner', 'partner', '', { required: true, limit: 100 })}
      ${field('Placement URL', 'url', '', { required: true, type: 'url', limit: 400 })}</div>`)}
      ${panel('Creative and evidence', `<div class="fields stack">
      ${field('Exact creative copy', 'copy', '', { required: true, rows: 6, limit: 5000 })}
      ${field('Offer terms or supporting evidence', 'evidence', '', { required: true, rows: 3, limit: 1800 })}
      </div>${actionRow('Submit for review')}`)}</form>`;
}

function findingPanel(version) {
  return panel('Preflight findings', version.findings.length ? version.findings.map(finding => `
    <article class="notice-box warn">${icon('flag')}<div><strong>${esc(finding.title)}</strong>
    ${finding.excerpt ? `<blockquote>${esc(finding.excerpt)}</blockquote>` : ''}<p>${esc(finding.guidance)}</p>
    <a class="source" href="${esc(finding.source)}" target="_blank" rel="noopener noreferrer">${esc(finding.label)} ↗</a></div></article>`).join('') :
    `<div class="notice-box clear">${icon('check')}<div><strong>No issues flagged by sample checks</strong><p>Review the creative, evidence, and intended placement before approval.</p></div></div>`);
}
function changesPanel(change) {
  return panel('Requested changes', `<p>${esc(change.note)}</p>
    ${change.quote ? `<blockquote>${esc(change.quote)}</blockquote>` : ''}
    <small>Compliance · Version ${change.version} · ${timestamp(change.at)}</small>`);
}
function decisionPanel(item) {
  if (!item.decision) return '';
  return panel('Approval record', `<div class="notice-box clear">${icon('check')}<div><strong>Version ${item.decision.version} approved</strong>
    <p>${esc(item.decision.rationale)}</p><small>Compliance · ${timestamp(item.decision.at)}</small></div></div>`);
}
function eventPanel(item) {
  return panel('Activity', `<ol class="activity">${item.activity.slice().reverse().map(event => `<li>
    <strong>${esc(event.type)} · v${event.version}</strong><span>${roleNames[event.role]} · ${timestamp(event.at)}</span>
    </li>`).join('')}</ol>`);
}
function reviewForm(item) {
  if (formMode === 'feedback') {
    const quote = latest(item).findings[0]?.excerpt || '';
    return panel('Request changes', `<form class="fields stack" data-command="request_changes">
      ${field('Copy excerpt (optional)', 'quote', quote, { limit: 320 })}
      ${field('Requested change', 'note', '', { required: true, rows: 4 })}
      ${actionRow('Send to marketing', 'chat')}
    </form>`);
  }
  if (formMode === 'approve') {
    return panel('Approve version ' + latest(item).number, `<form class="fields stack" data-command="approve">
      ${field('Approval rationale', 'note', '', { required: true, rows: 3 })}
      <label class="check-field"><input name="confirmed" type="checkbox" required> I reviewed version ${latest(item).number}, its evidence, and its intended placement.</label>
      ${actionRow('Approve version ' + latest(item).number, 'check')}
    </form>`);
  }
  return '';
}
function detail(item) {
  const version = latest(item);
  const marketing = model.role === 'marketing';
  const actions = version.number > 1 ? [button('Compare versions', 'compare', 'compare', 'secondary')] : [];
  if (!marketing && ['submitted', 'resubmitted'].includes(item.status)) actions.push(button('Start review', 'claim', 'shield'));
  if (!marketing && item.status === 'in_review') {
    actions.push(button('Request changes', 'feedback', 'chat', 'secondary'), button('Approve', 'approve', 'check'));
  }
  if (marketing && item.status === 'changes_requested') actions.push(button('Revise submission', 'revise', 'arrow'));
  return back(marketing ? 'My submissions' : 'Review queue') + heading(item.reference + ' / SUBMISSION', item.title,
    item.product + ' · ' + (item.partner || item.channel) + ' · Version ' + version.number, actions.join('')) +
    `<div class="meta-band">${status(item)}<span>${icon('clock')} Launch ${day(item.launch)}</span><span>Next owner · ${headers[item.status]}</span>
    ${button('Refresh', 'refresh', 'refresh', 'bare')}</div>
    <div class="detail-grid"><div class="column">${panel('Submitted creative', showCopy(version.copy) + `<dl class="facts">${term('Channel', item.channel)}
    ${term('Intended placement', item.url)}${term('Supporting evidence', version.evidence)}${version.note ? term('Revision summary', version.note) : ''}</dl>`)}
    ${item.changes.length ? changesPanel(item.changes.at(-1)) : ''}${decisionPanel(item)}</div>
    <div class="column">${reviewForm(item)}${findingPanel(version)}${eventPanel(item)}</div></div>`;
}

function revise(item) {
  const version = latest(item);
  return back('Submission') + heading('MARKETING REVISION', 'Revise submission', item.title,
    item.title === 'Personal loan landing page' ? button('Use sample revision', 'sample-revision', 'copy', 'secondary') : '') +
    `<div class="detail-grid">${panel('Version ' + (version.number + 1), `<form class="fields stack" data-command="revise">
      ${field('Revised creative copy', 'copy', version.copy, { required: true, rows: 7, limit: 5000 })}
      ${field('Supporting evidence', 'evidence', version.evidence, { required: true, rows: 3, limit: 1800 })}
      ${field('Summary of changes', 'note', '', { required: true, rows: 3, limit: 900 })}
      ${actionRow('Resubmit version ' + (version.number + 1))}
    </form>`)}${changesPanel(item.changes.at(-1))}</div>`;
}
function diffLines(copy, other, style) {
  const remaining = new Map();
  for (const line of other.split('\n')) remaining.set(line, (remaining.get(line) || 0) + 1);
  return copy.split('\n').map(line => {
    const count = remaining.get(line) || 0;
    if (count) remaining.set(line, count - 1);
    const content = esc(line) || '&nbsp;';
    const marked = style === 'removed' ? `<del>${content}</del>` : `<ins>${content}</ins>`;
    return `<div class="diff-line ${count ? '' : style}">${count ? content : marked}</div>`;
  }).join('');
}

function compare(item) {
  const [before, after] = item.versions.slice(-2);
  const change = item.changes.find(request => request.version === before.number);
  const evidenceChanged = before.evidence !== after.evidence;
  return back('Submission') + heading(item.reference + ' / VERSION HISTORY', 'Compare versions', item.title) +
    `<div class="compare-grid">${panel('Version ' + before.number, diffLines(before.copy, after.copy, 'removed') +
      (evidenceChanged ? `<dl class="facts">${term('Previous evidence', before.evidence)}</dl>` : ''))}
    ${panel('Version ' + after.number, diffLines(after.copy, before.copy, 'added') +
      `<dl class="facts">${evidenceChanged ? term('Updated evidence', after.evidence) : ''}${term('Revision summary', after.note)}</dl>`)}</div>
    <div class="detail-grid spaced">${change ? changesPanel(change) : ''}${findingPanel(after)}</div>`;
}
function render({ focus = false } = {}) {
  const role = model?.role;
  $('#top').innerHTML = `<div class="brand-area"><button class="brand brand-button" type="button" data-action="queue"><span class="brand-mark">${icon('shield')}</span>ClearPath<span class="brand-light"> Financial</span></button>
  <span class="brand-separator"></span><span class="brand-context">Marketing Compliance</span></div>
  <div class="top-right">${role ? `<span class="avatar">${role === 'marketing' ? 'M' : 'C'}</span><span class="persona"><strong>${roleNames[role]}</strong><small>Workspace ${model.workspace}</small></span>` : ''}</div>`;
  $('#layout').classList.toggle('full-width', !role);
  $('#sidebar').hidden = !role;
  $('#sidebar').innerHTML = role ? `<nav aria-label="Workspace"><div class="eyebrow side-label">WORKSPACE</div>
    <button type="button" class="nav-button active" data-action="queue">${icon('queue')}${role === 'marketing' ? 'My submissions' : 'Review queue'}</button>
    ${role === 'marketing' ? `<button type="button" class="nav-button" data-action="intake">${icon('plus')}New submission</button>` : ''}</nav>
    <div class="sidebar-bottom"><small>Workspace ${model.workspace}</small>${button('Leave session', 'leave', null, 'bare')}</div>` : '';
  const item = current();
  if (!role) $('#main').innerHTML = landing();
  else if (screen === 'intake' && role === 'marketing') $('#main').innerHTML = intake();
  else if (screen === 'revise' && item?.status === 'changes_requested' && role === 'marketing') $('#main').innerHTML = revise(item);
  else if (screen === 'compare' && item?.versions.length > 1) $('#main').innerHTML = compare(item);
  else if (item && screen !== 'queue') $('#main').innerHTML = detail(item);
  else $('#main').innerHTML = queue();
  if (focus) { $('#main').focus({ preventScroll: true }); window.scrollTo(0, 0); }
}

function navigate(next) {
  formMode = '';
  screen = next;
  render({ focus: true });
}

function leave(message = '') {
  token = null;
  model = null;
  formMode = '';
  pendingMutation = null;
  landingError = message;
  writeSession(TOKEN_KEY, null);
  render({ focus: true });
}
async function refresh(announce = false) {
  if (!token || busy || refreshing) return;
  refreshing = true;
  const currentToken = token;
  try {
    const state = await request('GET');
    if (token !== currentToken || busy) return;
    const changed = JSON.stringify(model?.submissions) !== JSON.stringify(state.submissions);
    // A background refresh must preserve the exact version shown in an in-progress form.
    if (changed && !$('#main form')) { model = state; render(); }
    else if (changed && announce && $('#main form')) flash('This record changed. Return to the submission to load the latest version.');
    if (announce && !changed) flash('Workspace is up to date.');
    if (announce && changed && !$('#main form')) flash('Workspace refreshed.');
  } catch (error) {
    if (token !== currentToken) return;
    if (error.status === 401) leave(error.message);
    else if (announce) flash(error.message);
  } finally { refreshing = false; }
}

async function mutate(command, control) {
  if (busy) return;
  const key = JSON.stringify(command);
  pendingMutation = pendingMutation?.key === key ? pendingMutation : { key, id: crypto.randomUUID() };
  busy = true;
  if (control) control.disabled = true;
  const formError = $('.form-error');
  if (formError) formError.textContent = '';
  try {
    const response = await request('POST', { ...command, requestId: pendingMutation.id });
    pendingMutation = null;
    model = response;
    selected = response.selectedId;
    navigate(command.action === 'revise' ? 'compare' : 'detail');
    const messages = { submit: 'Sent to compliance.', claim: 'Review started.', request_changes: 'Sent back to marketing.', revise: 'Revision sent to compliance.', approve: 'Approval recorded.' };
    flash(messages[command.action]);
  } catch (error) {
    if (error.status && error.status < 500) pendingMutation = null;
    if (error.status === 401) leave(error.message);
    else if (formError) formError.textContent = error.message;
    else flash(error.message);
  } finally {
    busy = false;
    if (control) control.disabled = false;
  }
}

function submissionCommand(action, input = {}) {
  const item = current();
  return { ...input, action, id: item.id, revision: item.revision, version: latest(item).number };
}
function updateChannel(form) {
  const affiliate = form.elements.channel.value === 'Affiliate';
  form.elements.partner.closest('label').hidden = !affiliate;
  form.elements.partner.required = affiliate;
  form.elements.url.required = affiliate;
}

document.addEventListener('click', async event => {
  const target = event.target.closest('[data-action]');
  if (!target || busy) return;
  const [action, id] = target.dataset.action.split(':');
  if (action === 'create') {
    busy = true;
    target.disabled = true;
    try {
      links = await request('POST', { action: 'create' });
      writeSession(PAIRS_KEY, JSON.stringify(links));
      landingError = '';
    } catch (error) { landingError = error.message; }
    finally { busy = false; render({ focus: true }); }
  }
  if (action === 'copy' && links) {
    try { await navigator.clipboard.writeText(sessionLink(id)); flash('Session link copied.'); }
    catch { flash('Use the Open session link to join this workspace.'); }
  }
  if (action === 'leave') leave();
  if (action === 'queue') navigate('queue');
  if (action === 'intake') navigate('intake');
  if (action === 'open') { selected = id; navigate('detail'); }
  if (action === 'back') navigate(['compare', 'revise'].includes(screen) ? 'detail' : 'queue');
  if (['revise', 'compare'].includes(action)) navigate(action);
  if (action === 'refresh') await refresh(true);
  if (action === 'claim') await mutate(submissionCommand('claim'), target);
  if (['feedback', 'approve'].includes(action)) {
    formMode = formMode === action ? '' : action;
    render();
    $('#main form textarea')?.focus();
  }
  if (action === 'sample') {
    const date = new Date();
    date.setDate(date.getDate() + 7);
    const values = {
      title: 'Personal loan landing page', launch: date.toISOString().slice(0, 10), product: 'Personal loan', channel: 'Affiliate',
      partner: 'RateBridge', url: 'https://ratebridge.example/clearpath-personal-loan', copy: sampleCopy, evidence: sampleEvidence
    };
    const form = $('#intake-form');
    for (const [key, value] of Object.entries(values)) form.elements[key].value = value;
    updateChannel(form);
    form.elements.title.focus();
  }
  if (action === 'sample-revision') {
    const form = $('#main form');
    form.elements.copy.value = sampleRevision;
    form.elements.note.value = 'Removed the monthly payment claim and kept the affiliate disclosure with the offer.';
    form.elements.copy.focus();
  }
});

document.addEventListener('change', event => {
  if (event.target.id === 'filter') {
    filter = event.target.value;
    render();
    $('#filter').focus();
  }
  if (event.target.form?.id === 'intake-form' && event.target.name === 'channel') updateChannel(event.target.form);
});

document.addEventListener('submit', async event => {
  const form = event.target;
  const action = form.dataset.command;
  if (!action) return;
  event.preventDefault();
  if (busy) return;
  const input = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, String(value).trim()]));
  if (action === 'approve') input.confirmed = form.elements.confirmed.checked;
  const command = action === 'submit' ? { ...input, action } : submissionCommand(action, input);
  await mutate(command, event.submitter);
});

window.addEventListener('focus', () => { if (model) void refresh(); });
setInterval(() => { if (model && document.visibilityState === 'visible') void refresh(); }, 18000);
if (token) {
  try { model = await request('GET'); render(); }
  catch (error) {
    if (error.status === 401) leave(error.message);
    else {
      $('#main').innerHTML = panel('Could not load this session', `<p>${esc(error.message)}</p><a class="button secondary" href="${esc(location.pathname)}">Retry session</a>`);
    }
  }
} else render();
