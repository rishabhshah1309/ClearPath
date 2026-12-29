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
  link: '<path d="M10 13a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-2 2m2 5a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l2-2"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M5 17v4h14v-4"/>',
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
let findingFocus = '';
let compareFrom = 0;
let compareTo = 0;
let filter = 'all';
let busy = false;
let refreshing = false;
let pendingMutation = null;
let landingError = '';
let toastTimer;
const uploads = new WeakMap();

const current = () => model?.submissions.find(item => item.id === selected);
const latest = item => item.versions.at(-1);
const openFindings = current => current.findings.filter(finding => !current.dispositions?.[finding.id]);
const highRisk = findings => findings.some(finding => (finding.severity || (finding.id === 'card' ? 'Review' : 'High')) === 'High');
const isReviewWork = item => ['submitted', 'in_review', 'resubmitted'].includes(item.status);
const reviewTarget = item => item.reviewDue || item.launch;
const dayPT = () => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date()).map(part => [part.type, part.value]));
  return parts.year + '-' + parts.month + '-' + parts.day;
};
const canVerify = item => item.channel === 'Affiliate' && item.status === 'approved';
const openFollowup = item => item.placement?.followups.find(followup => !followup.closedAt);
const activeHold = followup => Boolean(followup?.hold && !followup.hold.releasedAt);
const caseStage = followup => followup.closedAt ? 'closed' : followup.stage ?? 'awaiting_hold';
const caseStages = {
  awaiting_hold: ['Awaiting placement hold', 'Compliance'],
  awaiting_correction: ['Awaiting correction', 'Marketing'],
  awaiting_verification: ['Awaiting verification', 'Compliance'],
  ready_for_release: ['Verified · Hold release pending', 'Compliance'],
  closed: ['Remediation closed', 'Complete']
};
const placementCommands = ['observe_placement', 'hold_placement', 'submit_correction', 'verify_correction', 'release_hold'];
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

async function request(method, body, path = '/api/workspace') {
  const headers = { accept: 'application/json' };
  if (token) headers.authorization = 'Bearer ' + token;
  if (body) headers['content-type'] = 'application/json';
  const response = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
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
    <p>Review creative before launch, approve the exact version, and manage corrections when affiliate placements differ.</p>
    ${links ? `<div class="hero-actions">${button('Start another guided demo', 'create:sample', 'plus', 'secondary')}${button('Create blank workspace', 'create', null, 'secondary')}</div>`
      : `<div class="hero-actions">${button('Start guided demo', 'create:sample', 'arrow')}${button('Create blank workspace', 'create', null, 'secondary')}</div>
      <p class="link-note">The guided demo opens a sample queue. Use a blank workspace to try intake from scratch.</p>`}
    ${landingError ? `<p class="landing-error" role="alert">${esc(landingError)}</p>` : ''}
    </section>${options}
    <section class="how" aria-label="Review workflow">${[['file','Submit','Marketing adds creative and evidence.'],['chat','Review','Compliance requests changes.'],['compare','Revise','Marketing submits a new version.'],['check','Approve','Compliance approves the exact version.'],['link','Remediate','Hold a mismatched placement until Compliance verifies the correction.']].map(([glyph,title,detail]) => `
      <div>${icon(glyph)}<h2>${title}</h2><p>${detail}</p></div>`).join('')}</section>
    <p class="link-note">This assessment workspace is for fictional campaign content.</p>
    </div>`;
}

function duration(ms) {
  if (ms < 60_000) return '<1 min';
  if (ms < 3_600_000) return Math.round(ms / 60_000) + ' min';
  if (ms < 86_400_000) return (ms / 3_600_000).toFixed(1) + ' hr';
  return (ms / 86_400_000).toFixed(1) + ' days';
}

function throughput(items) {
  const elapsed = items.filter(item => item.decision).map(item => Date.parse(item.decision.at) - Date.parse(item.versions[0].at));
  elapsed.sort((a, b) => a - b);
  const mid = Math.floor(elapsed.length / 2);
  const median = elapsed.length ? (elapsed[mid] + elapsed[Math.floor((elapsed.length - 1) / 2)]) / 2 : null;
  const revisionTimes = items.flatMap(item => item.changes.flatMap(change => {
    const reply = item.versions.find(version => version.number === change.version + 1);
    return reply ? [Date.parse(reply.at) - Date.parse(change.at)] : [];
  }));
  const meanRevision = revisionTimes.length ? revisionTimes.reduce((total, time) => total + time, 0) / revisionTimes.length : null;
  const reviewerTimes = items.filter(item => item.decision).map(item => {
    let start = 0;
    let total = 0;
    for (const event of item.activity) {
      if (event.type === 'Submitted for review' || event.type === 'Revision submitted') start = Date.parse(event.at);
      if (start && ['Changes requested', 'Approved'].includes(event.type)) {
        total += Date.parse(event.at) - start;
        start = 0;
      }
    }
    return total;
  });
  const meanReviewer = reviewerTimes.length ? reviewerTimes.reduce((total, time) => total + time, 0) / reviewerTimes.length : null;
  return `<div class="throughput">
    <div><strong>${median === null ? '—' : esc(duration(median))}</strong><span>Median time to approval</span></div>
    <div><strong>${meanReviewer === null ? '—' : esc(duration(meanReviewer))}</strong><span>Avg. time with compliance</span></div>
    <div><strong>${meanRevision === null ? '—' : esc(duration(meanRevision))}</strong><span>Avg. wait for a submitted revision</span></div>
    <div><strong>${items.filter(openFollowup).length}</strong><span>Open affiliate follow-ups</span></div>
  </div>`;
}
function queue() {
  const role = model.role;
  const stageOrder = { in_review: 0, resubmitted: 0, submitted: 0, changes_requested: 1, approved: 2 };
  const guided = model.submissions.find(item => item.id === model.demoId);
  const available = model.submissions.filter(item => filter === 'all' || item.status === filter)
    .sort((a, b) => stageOrder[a.status] - stageOrder[b.status] || reviewTarget(a).localeCompare(reviewTarget(b)) ||
      Number(highRisk(openFindings(latest(b)))) - Number(highRisk(openFindings(latest(a)))));
  const today = dayPT();
  const metrics = [
    ['Ready for review', model.submissions.filter(item => ['submitted', 'resubmitted'].includes(item.status)).length, 'queue'],
    ['In review', model.submissions.filter(item => item.status === 'in_review').length, 'clock'],
    ['Waiting on marketing', model.submissions.filter(item => item.status === 'changes_requested').length, 'chat'],
    ['Review target overdue', model.submissions.filter(item => isReviewWork(item) && reviewTarget(item) < today).length, 'flag']
  ];
  return heading('SHARED WORKSPACE', role === 'marketing' ? 'My submissions' : 'Review queue',
    role === 'marketing' ? 'Submit creative and track what needs your attention.' : 'Track incoming creative, revisions, and decisions.',
    button('Refresh', 'refresh', 'refresh', 'secondary') + (role === 'marketing' ? button('New submission', 'intake', 'plus') : '')) +
    (guided ? `<aside class="demo-callout guided-callout"><span class="callout-icon">${icon('file')}</span>
      <div><strong>Guided demo · ${esc(guided.title)}</strong><p>${role === 'marketing' ? 'See what compliance requested, then submit a revision.' : 'Review the flagged payment claim, request changes, then verify the approved placement.'}</p></div>
      ${button('Open guided case', 'open:' + guided.id, 'arrow', 'secondary')}</aside>` : '') +
    `<section class="stats" aria-label="Queue totals">${metrics.map(([label, value, glyph]) =>
      `<article class="stat"><span class="stat-icon">${icon(glyph)}</span><div><strong>${value}</strong><span>${label}</span></div></article>`).join('')}</section>
      <section class="panel"><div class="panel-head queue-head"><h2>Submissions</h2><label class="filter">Status <select id="filter">
      <option value="all">All statuses</option>${Object.entries(statusInfo).map(([key, [label]]) => `<option value="${key}" ${filter === key ? 'selected' : ''}>${label}</option>`).join('')}
      </select></label></div>${available.length ? `<div class="table-wrap"><table><thead><tr>
      <th scope="col">Creative</th><th scope="col">Status</th><th scope="col">Next owner</th><th scope="col">Findings</th><th scope="col">Review target</th><th scope="col">Launch</th>
      </tr></thead><tbody>${available.map(item => {
        const current = latest(item);
        const followup = openFollowup(item);
        const unresolved = item.status === 'approved' ? [] : openFindings(current);
        const target = reviewTarget(item);
        return `<tr>
      <td><button type="button" class="record-link" data-action="open:${item.id}">${esc(item.title)}${icon('arrow')}</button>
      <small>${item.reference} · ${esc(item.product)} · ${esc(item.partner || item.channel)} · v${current.number}</small></td>
      <td>${status(item)}${activeHold(followup) ? '<small class="overdue">Placement on hold</small>' : ''}</td>
      <td>${followup ? caseStages[caseStage(followup)][1] : headers[item.status]}</td>
      <td>${unresolved.length ? `<span class="badge ${highRisk(unresolved) ? 'amber' : 'blue'}">${unresolved.length} open${highRisk(unresolved) ? ' · high priority' : ''}</span>` : '—'}</td>
      <td>${isReviewWork(item) ? `<span class="${target < today ? 'overdue' : ''}">${day(target)}${target < today ? ' · Overdue' : target === today ? ' · Today' : ''}</span>` : '—'}</td><td>${day(item.launch)}</td>
      </tr>`;
      }).join('')}</tbody></table></div>` : `<div class="empty"><span class="callout-icon">${icon('queue')}</span>
      <strong>${model.submissions.length ? 'No submissions with this status' : 'No submissions yet'}</strong>
      <p>${role === 'marketing' ? 'New creative and compliance feedback will appear here.' : 'Creative appears here after marketing submits it.'}</p></div>`}</section>` +
      (role === 'compliance' ? `<div class="spaced">${panel('Workspace turnaround', throughput(model.submissions))}</div>` : '');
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
      ${proofField()}</div><div id="draft-findings" aria-live="polite"></div>
      <div class="form-end"><p class="form-error" role="alert"></p>
      <button class="button secondary" type="submit" data-preview="true">${icon('shield')}Run preflight</button>
      <button class="button primary" type="submit">${icon('arrow')}Submit for review</button></div>`)}</form>`;
}

function proofField(previous, label = 'Creative proof (optional)') {
  return `<label>${label}<input name="proofFile" type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg">
    <small>PDF, PNG or JPEG up to 2 MB.</small></label>
    ${previous ? `<label class="check-field"><input name="keepProof" type="checkbox"> Keep the previous proof if no replacement is selected</label>` : ''}`;
}
function proofMarkup(proof) {
  if (!proof) return '';
  return `<div class="proof-row"><div><strong>${esc(proof.name)}</strong><small>${Math.max(1, Math.ceil(proof.size / 1024))} KB · Saved with this version</small></div>
    <div class="form-actions">${proof.type.startsWith('image/') ? button('View proof', 'view-proof:' + proof.id, 'file', 'secondary') : ''}
    ${button('Download proof', 'download-proof:' + proof.id, 'download', 'secondary')}</div></div>`;
}

async function addSampleProof(form, copy, name) {
  if (form.elements.proofFile.files.length) return;
  busy = true;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 840;
    canvas.height = 400;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.fillStyle = '#eef4ff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#152236';
    context.fillRect(0, 0, canvas.width, 78);
    context.fillStyle = '#ffffff';
    context.font = 'bold 26px sans-serif';
    context.fillText('RateBridge · Demo placement', 34, 50);
    context.fillStyle = '#152236';
    context.font = '26px sans-serif';
    let y = 134;
    for (const paragraph of copy.split('\n')) {
      let line = '';
      for (const word of paragraph.split(' ')) {
        const candidate = line ? line + ' ' + word : word;
        if (context.measureText(candidate).width > 770 && line) {
          context.fillText(line, 34, y);
          y += 35;
          line = word;
        } else line = candidate;
      }
      context.fillText(line, 34, y);
      y += 53;
    }
    const proof = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!proof || form.elements.proofFile.files.length) return;
    const transfer = new DataTransfer();
    transfer.items.add(new File([proof], name, { type: 'image/png' }));
    form.elements.proofFile.files = transfer.files;
  } catch {
    flash('Sample copy filled. You can choose a creative proof file.');
  } finally { busy = false; }
}
function findingsMarkup(findings, dispositions = {}, actionable = false) {
  return findings.length ? findings.map(finding => {
    const disposition = dispositions[finding.id];
    return `<article class="notice-box ${disposition ? 'clear' : 'warn'}">${icon(disposition ? 'check' : 'flag')}<div>
    <span class="badge ${disposition ? 'teal' : 'amber'}">${disposition ? (disposition.outcome === 'verified' ? 'Verified with evidence' : 'Not applicable') : highRisk([finding]) ? 'High priority' : 'Needs review'}</span>
    <strong class="finding-title">${esc(finding.title)}</strong>
    ${finding.excerpt ? `<blockquote>${esc(finding.excerpt)}</blockquote>` : ''}<p>${esc(finding.guidance)}</p>
    <a class="source" href="${esc(finding.source)}" target="_blank" rel="noopener noreferrer">${esc(finding.label)} ↗</a>
    ${disposition ? `<p class="disposition-note">${esc(disposition.note)}</p>` : ''}
    ${actionable ? `<div class="form-actions">${disposition ? button('Reopen finding', 'reopen:' + finding.id, null, 'secondary')
      : button('Address finding', 'resolve:' + finding.id, 'check', 'secondary') + button('Request change', 'review-finding:' + finding.id, 'chat', 'secondary')}</div>` : ''}
    </div></article>`;
  }).join('') :
    `<div class="notice-box clear">${icon('check')}<div><strong>No issues flagged by sample checks</strong><p>Review the creative, evidence, and intended placement before approval.</p></div></div>`;
}
function findingPanel(version, actionable = false) {
  return panel('Preflight findings', `<p class="finding-count">${openFindings(version).length} open · ${esc(version.policyVersion || 'Earlier demo policy')}</p>` +
    findingsMarkup(version.findings, version.dispositions, actionable));
}
function changesPanel(change) {
  return panel('Requested changes', `<p>${esc(change.note)}</p>
    ${change.quote ? `<blockquote>${esc(change.quote)}</blockquote>` : ''}
    <small>Compliance · Version ${change.version} · ${timestamp(change.at)}</small>`);
}
function decisionPanel(item) {
  if (!item.decision) return '';
  const held = activeHold(openFollowup(item));
  return panel('Approval record', `<div class="notice-box clear">${icon('check')}<div><strong>Version ${item.decision.version} approved</strong>
    <p>${esc(item.decision.rationale)}</p><small>Compliance · ${timestamp(item.decision.at)}</small></div></div>
    ${held ? '<p class="overdue">Affiliate placement on hold. Check the placement record before sharing this creative with the partner.</p>' : ''}
    <div class="form-actions">${button('Download record', 'export', 'download', 'secondary')}
    ${canVerify(item) ? button('Open placement record', 'placement', 'link', 'secondary') : ''}</div>`);
}
function eventPanel(item) {
  return panel('Activity', `<ol class="activity">${item.activity.slice().reverse().map(event => `<li>
    <strong>${esc(event.type)} · v${event.version}</strong><span>${roleNames[event.role]} · ${timestamp(event.at)}</span>
    ${event.disposition ? `<span class="activity-note">${esc(event.disposition.note)}</span>` : ''}
    </li>`).join('')}</ol>`);
}
function reviewForm(item) {
  const finding = latest(item).findings.find(entry => entry.id === findingFocus);
  if (formMode === 'disposition' && finding) {
    return panel('Address ' + esc(finding.title), `<form class="fields stack" data-command="finding_disposition">
      <input name="findingId" type="hidden" value="${esc(finding.id)}">
      <label>Disposition<select name="outcome"><option value="verified">Verified with evidence</option><option value="not_applicable">Not applicable</option></select></label>
      ${field('Evidence or rationale', 'note', '', { required: true, rows: 4, limit: 900 })}
      ${actionRow('Save finding disposition', 'check')}
    </form>`);
  }
  if (formMode === 'feedback') {
    const quote = finding?.excerpt || latest(item).findings[0]?.excerpt || '';
    return panel('Request changes', `<form class="fields stack" data-command="request_changes">
      ${finding ? `<p>Finding · ${esc(finding.title)}</p><input type="hidden" name="findingId" value="${esc(finding.id)}">` : ''}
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
  const unresolved = openFindings(version);
  const actions = version.number > 1 ? [button('Compare versions', 'compare', 'compare', 'secondary')] : [];
  if (!marketing && ['submitted', 'resubmitted'].includes(item.status)) actions.push(button('Start review', 'claim', 'shield'));
  if (!marketing && item.status === 'in_review') {
    actions.push(button('Request changes', 'feedback', 'chat', 'secondary'));
    if (!unresolved.length) actions.push(button('Approve', 'approve', 'check'));
  }
  if (marketing && item.status === 'changes_requested') actions.push(button('Revise submission', 'revise', 'arrow'));
  return back(marketing ? 'My submissions' : 'Review queue') + heading(item.reference + ' / SUBMISSION', item.title,
    item.product + ' · ' + (item.partner || item.channel) + ' · Version ' + version.number, actions.join('')) +
    `<div class="meta-band">${status(item)}<span>${icon('clock')} Launch ${day(item.launch)}</span>
    ${isReviewWork(item) ? `<span>Review target · ${day(reviewTarget(item))}</span>` : ''}<span>Next owner · ${headers[item.status]}</span>
    ${button('Refresh', 'refresh', 'refresh', 'bare')}</div>
    <div class="detail-grid"><div class="column">${panel('Submitted creative', showCopy(version.copy) + `<dl class="facts">${term('Channel', item.channel)}
    ${term('Intended placement', item.url)}${term('Supporting evidence', version.evidence)}${version.note ? term('Revision summary', version.note) : ''}</dl>` + proofMarkup(version.proof))}
    ${item.changes.length ? changesPanel(item.changes.at(-1)) : ''}${decisionPanel(item)}</div>
    <div class="column">${reviewForm(item)}
    ${!marketing && item.status === 'in_review' && unresolved.length ? `<div class="notice-box warn">${icon('flag')}<div><strong>Approval paused</strong><p>Address the findings with evidence or request a revision from marketing.</p></div></div>` : ''}
    ${findingPanel(version, !marketing && item.status === 'in_review')}${eventPanel(item)}</div></div>`;
}

function revise(item) {
  const version = latest(item);
  return back('Submission') + heading('MARKETING REVISION', 'Revise submission', item.title,
    item.title === 'Personal loan landing page' ? button('Use sample revision', 'sample-revision', 'copy', 'secondary') : '') +
    `<div class="detail-grid">${panel('Version ' + (version.number + 1), `<form class="fields stack" data-command="revise">
      ${field('Revised creative copy', 'copy', version.copy, { required: true, rows: 7, limit: 5000 })}
      ${field('Supporting evidence', 'evidence', version.evidence, { required: true, rows: 3, limit: 1800 })}
      ${version.proof ? `<small>Previous proof · ${esc(version.proof.name)}</small>` : ''}
      ${proofField(version.proof)}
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
  const after = item.versions.find(version => version.number === compareTo) || latest(item);
  const before = item.versions.find(version => version.number === compareFrom && version.number < after.number) || item.versions[after.number - 2];
  const change = item.changes.find(request => request.version === before.number);
  const evidenceChanged = before.evidence !== after.evidence;
  const proofChanged = before.proof?.id !== after.proof?.id;
  const selector = (caption, id, versions, active) => `<label class="filter">${caption}
    <select id="${id}">${versions.map(version => `<option value="${version.number}" ${active === version.number ? 'selected' : ''}>Version ${version.number}</option>`).join('')}</select></label>`;
  return back('Submission') + heading(item.reference + ' / VERSION HISTORY', 'Compare versions', item.title) +
    `<div class="compare-controls">${selector('Earlier version', 'compare-from', item.versions.filter(version => version.number < after.number), before.number)}
    ${selector('Later version', 'compare-to', item.versions.slice(1), after.number)}</div>` +
    `<div class="compare-grid">${panel('Version ' + before.number, diffLines(before.copy, after.copy, 'removed') +
      (evidenceChanged ? `<dl class="facts">${term('Previous evidence', before.evidence)}</dl>` : '') +
      (proofChanged ? proofMarkup(before.proof) : ''))}
    ${panel('Version ' + after.number, diffLines(after.copy, before.copy, 'added') +
      `<dl class="facts">${evidenceChanged ? term('Updated evidence', after.evidence) : ''}${term('Revision summary', after.note)}</dl>` +
      (proofChanged ? proofMarkup(after.proof) || '<p>The revision removes the prior proof.</p>' : ''))}</div>
    <div class="detail-grid spaced">${change ? changesPanel(change) : ''}${findingPanel(after)}</div>`;
}

function placementList() {
  const rows = model.submissions.filter(canVerify).sort((a, b) =>
    Number(activeHold(openFollowup(b))) - Number(activeHold(openFollowup(a))));
  return heading('PARTNER OVERSIGHT', 'Affiliate placements', 'Track live checks, correction cases, and placement holds.',
    button('Refresh', 'refresh', 'refresh', 'secondary')) +
    panel('Approved affiliate creative', rows.length ? `<div class="placement-list">${rows.map(item => {
      const followup = openFollowup(item);
      const state = activeHold(followup) ? ['On hold', 'rose'] : followup ? ['Discrepancy open', 'amber'] :
        item.placement?.observations.length ? ['Verified', 'teal'] : ['Awaiting check', 'blue'];
      return `<div class="placement-row"><div><button type="button" class="record-link" data-action="open-placement:${item.id}">${esc(item.title)} ${icon('arrow')}</button>
      <small>${item.reference} · ${esc(item.partner)} · Approved v${item.decision.version}</small>
      ${followup ? `<small>${esc(followup.reference)} · ${caseStages[caseStage(followup)].join(' · ')}</small>` : ''}</div>
      <span class="badge ${state[1]}">${state[0]}</span></div>`;
    }).join('')}</div>` : '<p>Approved affiliate creative will appear here for verification.</p>');
}

function observationHistory(item) {
  const observations = item.placement?.observations || [];
  if (!observations.length) return panel('Placement check history', '<p>No placement checks recorded yet.</p>');
  return panel('Placement check history', observations.slice().reverse().map(observation => {
    const matches = observation.matchesCopy && observation.matchesPlacement;
    const verified = matches && observation.correctionMatches !== false;
    const result = observation.correctionId ? verified ? 'Correction verified' : 'Correction returned' :
      matches ? 'Matched approved copy and placement' : 'Discrepancy recorded';
    return `<details class="observation">
      <summary><span class="badge ${verified ? 'teal' : 'amber'}">${result}</span> <small>${timestamp(observation.at)} · v${observation.approvedVersion}${observation.caseRef ? ' · ' + esc(observation.caseRef) : ''}</small></summary>
      <dl class="facts">${term('Observed URL', observation.url)}
        ${term('Differences', [!observation.matchesCopy && 'Observed copy differs', !observation.matchesPlacement && 'Observed URL differs',
          observation.correctionMatches === false && 'Submitted correction differs'].filter(Boolean).join(' · ') || 'None')}
        ${observation.note ? term('Reviewer note', observation.note) : ''}</dl>${showCopy(observation.copy)}</details>`;
  }).join(''));
}

function caseFields(followup, correction) {
  return `<input type="hidden" name="caseRef" value="${esc(followup.reference)}">
    ${correction ? `<input type="hidden" name="correctionId" value="${esc(correction.id)}">` : ''}`;
}

function observationForm(item, followup, correction) {
  const verify = Boolean(correction);
  const form = `<form class="fields stack" data-command="${verify ? 'verify_correction' : 'observe_placement'}">
    ${verify ? caseFields(followup, correction) : ''}
    ${field('Observed URL', 'url', item.url, { required: true, type: 'url', limit: 400 })}
    ${field('Observed copy', 'copy', '', { required: true, rows: 6, limit: 5000 })}
    ${field(verify ? 'Verification rationale' : 'Reviewer note (optional)', 'note', '', { rows: 2, limit: 800, required: verify })}
    ${item.title === 'Personal loan landing page' ? `<div class="form-actions">
    ${button('Use sample live copy', 'sample-live', 'copy', 'secondary')}
    ${button('Use matching sample copy', 'copy-approved', 'copy', 'secondary')}</div>` : ''}
    ${actionRow(verify ? 'Verify correction' : 'Record placement check', 'link')}</form>`;
  return panel(verify ? 'Verify the marketing correction' : 'Compare observed placement',
    (verify ? '<p>Enter the copy you observed at the affiliate URL. ClearPath compares it and Marketing’s correction with the approved version.</p>'
      : '<p>Enter the copy observed at the partner URL. A mismatch opens a remediation case.</p>') + form);
}

function remediationSummary(item, followup) {
  const [state, owner] = caseStages[caseStage(followup)];
  const held = activeHold(followup);
  const lastVerification = item.placement.observations.findLast(observation => observation.caseRef === followup.reference && observation.correctionId);
  return `<div class="notice-box placement-result ${held || !followup.closedAt ? 'warn' : 'clear'}">${icon(held || !followup.closedAt ? 'flag' : 'check')}<div>
    <strong>${held ? 'Affiliate placement on hold' : followup.closedAt ? (followup.hold?.releasedAt ? 'Placement hold released' : 'Remediation closed') : 'Affiliate placement differs'}</strong>
    <p>${esc(followup.reference)} · ${state}${followup.closedAt ? '' : ' · Next action: ' + owner}</p>
    ${followup.hold ? `<p>${held ? 'Hold reason' : 'Release rationale'} · ${esc(held ? followup.hold.reason : followup.hold.releaseReason)}</p>` : ''}
    ${lastVerification && caseStage(followup) === 'awaiting_correction' ? `<p>Previous verification · ${esc(lastVerification.note)}</p>` : ''}
    </div></div>`;
}

function correctionHistory(followup) {
  if (!followup?.corrections?.length) return '';
  return panel('Marketing corrections', followup.corrections.slice().reverse().map((correction, offset) =>
    `<details class="observation" ${offset === 0 ? 'open' : ''}>
      <summary>Correction ${followup.corrections.length - offset} <small>· ${timestamp(correction.at)}</small></summary>
      <dl class="facts">${term('Corrected URL', correction.url)}${term('Correction summary', correction.note)}</dl>
      ${showCopy(correction.copy)}${proofMarkup(correction.proof)}</details>`).join(''));
}

function caseActions(item, followup) {
  const compliance = model.role === 'compliance';
  if (!followup || followup.closedAt) {
    return compliance ? observationForm(item) :
      panel('Placement checks', '<p>Compliance records what the affiliate published here.</p>');
  }
  const stage = caseStage(followup);
  const correction = followup.corrections?.at(-1);
  if (compliance && formMode === 'observation') {
    return observationForm(item) + button('Back to remediation', 'case-actions', 'back', 'bare');
  }
  if (compliance && stage === 'awaiting_hold') {
    return panel('Apply placement hold', `<p>Record why this affiliate placement should pause while Marketing works with the partner.</p>
      <form class="fields stack" data-command="hold_placement">${caseFields(followup)}
      ${field('Hold reason', 'note', '', { rows: 3, required: true, limit: 800 })}
      ${actionRow('Place on hold', 'flag')}</form>`);
  }
  if (!compliance && stage === 'awaiting_correction') {
    return panel('Submit a correction', `<form class="fields stack" data-command="submit_correction">${caseFields(followup)}
      ${field('Corrected URL', 'url', correction?.url || item.url, { type: 'url', required: true, limit: 400 })}
      ${field('Corrected copy', 'copy', correction?.copy || '', { rows: 6, required: true, limit: 5000 })}
      ${field('What changed', 'note', '', { rows: 3, required: true, limit: 800 })}
      ${proofField(null, 'Correction proof (optional)')}
      ${item.id === model.demoId ? button('Use sample correction', 'sample-correction', 'copy', 'secondary') : ''}
      ${actionRow('Send correction for verification')}</form>`);
  }
  if (compliance && stage === 'awaiting_verification') return observationForm(item, followup, correction);
  if (compliance && stage === 'ready_for_release') {
    return panel('Release the placement hold', `<p>The submitted correction and the observed placement match the approved version.</p>
      <form class="fields stack" data-command="release_hold">${caseFields(followup, correction)}
      ${field('Release rationale', 'note', '', { rows: 3, required: true, limit: 800 })}
      ${actionRow('Release placement hold', 'check')}</form>`) +
      button('Record another observation', 'observe-again', 'link', 'bare');
  }
  return panel('Next action', `<p>${stage === 'awaiting_hold' ? 'Compliance will review the discrepancy and decide whether to place the affiliate placement on hold.'
    : stage === 'awaiting_correction' ? 'Marketing is coordinating the correction with the affiliate.'
    : stage === 'awaiting_verification' ? 'Compliance will compare the corrected placement with the approved version.'
    : 'Compliance verified the correction. The placement remains on hold until Compliance records the release.'}</p>`);
}

function placement(item) {
  const approved = item.versions.find(version => version.number === item.decision.version);
  const followup = openFollowup(item) || item.placement?.followups.at(-1);
  const earlierCases = item.placement?.followups.filter(entry => entry.reference !== followup?.reference) || [];
  const result = item.placement?.observations.at(-1);
  const resultCard = followup ? remediationSummary(item, followup) : result ? `<div class="notice-box clear placement-result">${icon('check')}<div>
    <strong>Affiliate placement verified</strong><p>The observed URL and copy match the approved version.</p></div></div>` : '';
  return button('Affiliate placements', 'placements', 'back', 'bare') +
    heading(item.reference + ' / AFFILIATE VERIFICATION', 'Verify affiliate placement', item.title + ' · ' + item.partner,
      `<div class="form-actions">${button('Open submission', 'open:' + item.id, 'file', 'secondary')}
      ${button('Refresh', 'refresh', 'refresh', 'secondary')}</div>`) +
    resultCard + `<div class="detail-grid"><div class="column">
      ${panel('Approved version ' + approved.number, showCopy(approved.copy) + `<dl class="facts">${term('Approved URL', item.url)}</dl>`)}
      ${correctionHistory(followup)}${observationHistory(item)}
      ${earlierCases.length ? panel('Earlier remediation cases', earlierCases.slice().reverse().map(entry =>
        `<div><strong>${esc(entry.reference)}</strong><p>Closed ${timestamp(entry.closedAt)}${entry.hold?.releaseReason ? ' · ' + esc(entry.hold.releaseReason) : ''}</p></div>`).join('')) : ''}
      </div><div class="column">${caseActions(item, followup)}</div></div>`;
}

function render({ focus = false } = {}) {
  const role = model?.role;
  $('#top').innerHTML = `<div class="brand-area"><button class="brand brand-button" type="button" data-action="queue"><span class="brand-mark">${icon('shield')}</span>ClearPath<span class="brand-light"> Financial</span></button>
  <span class="brand-separator"></span><span class="brand-context">Marketing Compliance</span></div>
  <div class="top-right">${role ? `<span class="avatar">${role === 'marketing' ? 'M' : 'C'}</span><span class="persona"><strong>${roleNames[role]}</strong><small>Workspace ${model.workspace}</small></span>` : ''}</div>`;
  $('#layout').classList.toggle('full-width', !role);
  $('#sidebar').hidden = !role;
  $('#sidebar').innerHTML = role ? `<nav aria-label="Workspace"><div class="eyebrow side-label">WORKSPACE</div>
    <button type="button" class="nav-button ${!['intake', 'placements', 'placement'].includes(screen) ? 'active' : ''}" data-action="queue">${icon('queue')}${role === 'marketing' ? 'My submissions' : 'Review queue'}</button>
    ${role === 'marketing' ? `<button type="button" class="nav-button ${screen === 'intake' ? 'active' : ''}" data-action="intake">${icon('plus')}New submission</button>` : ''}
    <button type="button" class="nav-button ${['placements', 'placement'].includes(screen) ? 'active' : ''}" data-action="placements">${icon('link')}Affiliate placements</button></nav>
    <div class="sidebar-bottom"><small>Workspace ${model.workspace}</small>${button('Leave session', 'leave', null, 'bare')}</div>` : '';
  const item = current();
  if (!role) $('#main').innerHTML = landing();
  else if (screen === 'intake' && role === 'marketing') $('#main').innerHTML = intake();
  else if (screen === 'placements') $('#main').innerHTML = placementList();
  else if (screen === 'placement' && item && canVerify(item)) $('#main').innerHTML = placement(item);
  else if (screen === 'revise' && item?.status === 'changes_requested' && role === 'marketing') $('#main').innerHTML = revise(item);
  else if (screen === 'compare' && item?.versions.length > 1) $('#main').innerHTML = compare(item);
  else if (item && screen !== 'queue') $('#main').innerHTML = detail(item);
  else $('#main').innerHTML = queue();
  if (focus) { $('#main').focus({ preventScroll: true }); window.scrollTo(0, 0); }
}

function navigate(next) {
  formMode = '';
  findingFocus = '';
  compareFrom = 0;
  compareTo = 0;
  screen = next;
  render({ focus: true });
}

function leave(message = '') {
  token = null;
  model = null;
  formMode = '';
  findingFocus = '';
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
    navigate(command.action === 'revise' ? 'compare' : placementCommands.includes(command.action) ? 'placement' : 'detail');
    const messages = { submit: 'Sent to compliance.', claim: 'Review started.', request_changes: 'Sent back to marketing.',
      revise: 'Revision sent to compliance.', approve: 'Approval recorded.', observe_placement: 'Placement check saved.',
      hold_placement: 'Affiliate placement put on hold.', submit_correction: 'Correction sent to Compliance.',
      verify_correction: openFollowup(current())?.stage === 'ready_for_release' ?
        'Correction verified. The hold is still active.' : 'Correction returned to Marketing.',
      release_hold: 'Placement hold released and remediation closed.',
      finding_disposition: command.outcome === 'reopen' ? 'Finding reopened.' : 'Finding disposition recorded.' };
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

function textFields(form) {
  return Object.fromEntries([...new FormData(form)].filter(([, value]) => typeof value === 'string')
    .map(([key, value]) => [key, value.trim()]));
}

async function attachProof(form, control) {
  const file = form.elements.proofFile?.files[0];
  if (!file) return '';
  if (uploads.get(form)?.file === file) return uploads.get(form).id;
  const inline = form.querySelector('.form-error');
  if (file.size > 2 * 1024 * 1024) {
    inline.textContent = 'Choose a PDF, PNG, or JPEG proof up to 2 MB.';
    return null;
  }
  busy = true;
  if (control) control.disabled = true;
  inline.textContent = '';
  try {
    const url = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Could not read this file.'));
      reader.readAsDataURL(file);
    });
    const response = await request('POST', { action: 'attach_proof', name: file.name, data: url.split(',')[1] });
    uploads.set(form, { file, id: response.id });
    return response.id;
  } catch (error) {
    if (error.status === 401) leave(error.message);
    else inline.textContent = error.message;
    return null;
  } finally {
    busy = false;
    if (control) control.disabled = false;
  }
}

async function openProof(id, preview) {
  try {
    const proof = await request('GET', undefined, '/api/workspace?proof=' + encodeURIComponent(id));
    const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(proof.data), character => character.charCodeAt(0))], { type: proof.type }));
    if (preview && proof.type.startsWith('image/')) {
      const dialog = $('#proof-viewer');
      dialog.innerHTML = `<div class="proof-dialog-head"><h2 id="proof-title">${esc(proof.name)}</h2>
        <form method="dialog"><button class="button secondary" type="submit">Close</button></form></div>
        <img src="${esc(url)}" alt="${esc('Creative proof: ' + proof.name)}">`;
      dialog.addEventListener('close', () => { URL.revokeObjectURL(url); dialog.replaceChildren(); }, { once: true });
      dialog.showModal();
    } else download(url, proof.name);
  } catch (error) { flash(error.message); }
}

function download(url, name) {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function previewDraft(form, input, control) {
  busy = true;
  control.disabled = true;
  const errorField = form.querySelector('.form-error');
  const preview = $('#draft-findings');
  errorField.textContent = '';
  preview.textContent = 'Checking the draft…';
  try {
    const result = await request('POST', { ...input, action: 'preflight' });
    const latestForm = textFields(form);
    if (Object.keys(input).some(key => input[key] !== latestForm[key])) {
      preview.textContent = 'Draft changed. Run preflight again.';
    } else preview.innerHTML = `<h3>Draft preflight findings</h3>${findingsMarkup(result.findings)}`;
  } catch (error) {
    preview.textContent = '';
    if (error.status === 401) leave(error.message);
    else errorField.textContent = error.message;
  } finally {
    busy = false;
    control.disabled = false;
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
      links = await request('POST', { action: 'create', sample: id === 'sample' });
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
  if (action === 'placements') navigate('placements');
  if (action === 'placement') navigate('placement');
  if (action === 'open-placement') { selected = id; navigate('placement'); }
  if (action === 'observe-again' || action === 'case-actions') {
    formMode = action === 'observe-again' ? 'observation' : '';
    render();
    $('#main form textarea')?.focus();
  }
  if (action === 'open') { selected = id; navigate('detail'); }
  if (action === 'back') navigate(['compare', 'revise'].includes(screen) ? 'detail' : 'queue');
  if (['revise', 'compare'].includes(action)) navigate(action);
  if (action === 'refresh') await refresh(true);
  if (action === 'claim') await mutate(submissionCommand('claim'), target);
  if (['feedback', 'approve'].includes(action)) {
    findingFocus = '';
    formMode = formMode === action ? '' : action;
    render();
    $('#main form textarea')?.focus();
  }
  if (action === 'resolve' || action === 'review-finding') {
    findingFocus = id;
    formMode = action === 'resolve' ? 'disposition' : 'feedback';
    render();
    $('#main form textarea')?.focus();
  }
  if (action === 'reopen') await mutate(submissionCommand('finding_disposition', { findingId: id, outcome: 'reopen' }), target);
  if (action === 'view-proof' || action === 'download-proof') await openProof(id, action === 'view-proof');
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
    $('#draft-findings').textContent = '';
    form.elements.title.focus();
    await addSampleProof(form, sampleCopy, 'ratebridge-draft-proof.png');
  }
  if (action === 'sample-revision') {
    const form = $('#main form');
    form.elements.copy.value = sampleRevision;
    form.elements.note.value = 'Removed the monthly payment claim and kept the affiliate disclosure with the offer.';
    form.elements.copy.focus();
    await addSampleProof(form, sampleRevision, 'ratebridge-revision-proof.png');
  }
  if (action === 'sample-live' || action === 'copy-approved') {
    const item = current();
    const form = $('#main form');
    const approved = item.versions.find(version => version.number === item.decision.version);
    form.elements.url.value = item.url;
    form.elements.copy.value = action === 'sample-live' ? sampleCopy : approved.copy;
    form.elements.copy.focus();
  }
  if (action === 'sample-correction') {
    const item = current();
    const form = $('#main form[data-command="submit_correction"]');
    const approved = item.versions.find(version => version.number === item.decision.version);
    form.elements.url.value = item.url;
    form.elements.copy.value = approved.copy;
    form.elements.note.value = 'The affiliate restored the approved copy and removed the unapproved payment claim.';
    form.elements.copy.focus();
    await addSampleProof(form, approved.copy, 'ratebridge-corrected-placement.png');
  }
  if (action === 'export') {
    const item = current();
    const data = { schema: 'clearpath-review-record/v1', submission: item };
    download(URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })),
      item.reference + '-review-record.json');
  }
});

document.addEventListener('change', event => {
  if (event.target.id === 'filter') {
    filter = event.target.value;
    render();
    $('#filter').focus();
  }
  if (event.target.form?.id === 'intake-form' && event.target.name === 'channel') updateChannel(event.target.form);
  if (['compare-from', 'compare-to'].includes(event.target.id)) {
    const fieldId = event.target.id;
    if (fieldId === 'compare-from') compareFrom = Number(event.target.value);
    else compareTo = Number(event.target.value);
    render();
    $('#' + fieldId).focus();
  }
});

document.addEventListener('input', event => {
  if (event.target.form?.id === 'intake-form' && !busy) $('#draft-findings').textContent = '';
});

document.addEventListener('submit', async event => {
  const form = event.target;
  const action = form.dataset.command;
  if (!action) return;
  event.preventDefault();
  if (busy) return;
  const input = textFields(form);
  if (action === 'submit' && event.submitter?.dataset.preview) {
    await previewDraft(form, input, event.submitter);
    return;
  }
  if (action === 'approve') input.confirmed = form.elements.confirmed.checked;
  if (['submit', 'revise', 'submit_correction'].includes(action)) {
    const proofId = await attachProof(form, event.submitter);
    if (proofId === null) return;
    if (proofId) input.proofId = proofId;
    if (action === 'revise') input.keepProof = Boolean(form.elements.keepProof?.checked);
  }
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
