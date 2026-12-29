export const roleNames = { marketing: 'Marketing', compliance: 'Compliance' };
export const statusInfo = {
  submitted: ['Ready for review', 'blue', 'Compliance'],
  in_review: ['In review', 'blue', 'Compliance'],
  changes_requested: ['Changes requested', 'amber', 'Marketing'],
  resubmitted: ['Revision ready', 'teal', 'Compliance'],
  withdrawn: ['Withdrawn', 'amber', 'Closed'],
  rejected: ['Rejected', 'rose', 'Closed'],
  expired: ['Expired', 'rose', 'Renewal required'],
  approved: ['Approved', 'teal', 'Complete'],
};
export const sampleCopy = 'Payments from $199/month.\nExplore personal loans with ClearPath.\nWe may earn a commission if you apply through links on this page.';
export const sampleRevision = 'Explore personal loans with ClearPath.\nCheck which loan terms may be available to you.\nWe may earn a commission if you apply through links on this page.';
export const sampleEvidence = 'Demo offer brief PL-104. Verify any payment amount against the complete repayment terms before use.';
export const latest = item => item.versions.at(-1);
export const aiAddressed = (version,id) => ['verified','dismissed'].includes(version.aiDispositions?.[id]?.outcome);
export const pendingSuggestions = version => (version.aiPreflight?.findings || []).filter(issue=>!aiAddressed(version, issue.id));
export const openFindings = version => version.findings.filter(finding => !version.dispositions?.[finding.id]);
export const highRisk = findings => findings.some(finding => (finding.severity || (finding.id === 'card' ? 'Review' : 'High')) === 'High');
export const isReviewWork = item => ['submitted', 'in_review', 'resubmitted'].includes(item.status);
export const reviewTarget = item => item.reviewDue || item.launch;
export const day = date => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(new Date(date + 'T12:00:00'));
export const timestamp = date => new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(date));
export const canVerify = item => item.channel === 'Affiliate' && (item.status === 'approved' || (item.status === 'expired' && !!openFollowup(item)));
export const openFollowup = item => item.placement?.followups.find(caseRecord => !caseRecord.closedAt);
export const activeHold = caseRecord => Boolean(caseRecord?.hold && !caseRecord.hold.releasedAt);
export const caseStage = caseRecord => caseRecord.closedAt ? 'closed' : caseRecord.stage ?? 'awaiting_hold';
export const caseStages = {
  awaiting_hold: ['Awaiting placement hold', 'Compliance'],
  awaiting_correction: ['Awaiting correction', 'Marketing'],
  awaiting_verification: ['Awaiting verification', 'Compliance'],
  ready_for_release: ['Verified · Hold release pending', 'Compliance'],
  closed: ['Remediation closed', 'Complete'],
};
export const approvedVersion = item => item.versions.find(version => version.number === item.decision.version);

export function pacificDay() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
  return [parts.year, parts.month, parts.day].join('-');
}

export async function request(token, method, body, path = '/api/workspace') {
  const headers = { accept: 'application/json' };
  if (token) headers.authorization = 'Bearer ' + token;
  if (body) headers['content-type'] = 'application/json';
  const response = await fetch(path, { method, headers, body: body && JSON.stringify(body), cache: 'no-store' });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || 'The workspace did not respond. Try again.');
    error.status = response.status;
    throw error;
  }
  return data;
}

export function textFields(form) {
  return Object.fromEntries(Array.from(new FormData(form))
    .filter(([, value]) => typeof value === 'string')
    .map(([key, value]) => [key, value.trim()]));
}

export function fill(form, values, focus) {
  for (const [key, value] of Object.entries(values)) form.elements[key].value = value;
  form.elements.copy?.dispatchEvent(new Event('input', { bubbles: true }));
  form.elements[focus]?.focus();
}

export async function sampleProof(form, copy, name) {
  const input = form.elements.proofFile;
  if (!input || input.files.length) return;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 840;
    canvas.height = 400;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.fillStyle = '#eef4ff';
    context.fillRect(0, 0, 840, 400);
    context.fillStyle = '#152236';
    context.fillRect(0, 0, 840, 78);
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
        if (line && context.measureText(candidate).width > 770) {
          context.fillText(line, 34, y);
          y += 35;
          line = word;
        } else line = candidate;
      }
      context.fillText(line, 34, y);
      y += 53;
    }
    const proof = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!proof || input.files.length) return;
    const transfer = new DataTransfer();
    transfer.items.add(new File([proof], name, { type: 'image/png' }));
    input.files = transfer.files;
  } catch {
    // Browsers without canvas or DataTransfer can still choose a file manually.
  }
}

export function readProof(file) {
  if (file.size > 2 * 1024 * 1024) throw new Error('Choose a PDF, PNG, or JPEG proof up to 2 MB.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(new Error('Could not read this file.'));
    reader.readAsDataURL(file);
  });
}

export function download(url, name) {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
