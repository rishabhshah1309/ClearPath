const legacyKey = 'clearpath-core-session-v1';
const workspaceIdPattern = /^[a-f0-9]{32}$/;
const recordIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const tokenPattern = /^(live\.)?([a-f0-9]{32})\.[A-Za-z0-9_-]{43}$/;

function stored(key) {
  try { return sessionStorage.getItem(key); } catch { return null; }
}
function save(key, value) {
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch { /* A private browser can still use the original role link. */ }
}

export function credential(token) {
  const match = tokenPattern.exec(token || '');
  return match ? { mode: match[1] ? 'live' : 'demo', workspaceId: match[2] } : null;
}
function roleKey(mode, role, workspaceId) {
  return ['clearpath-access', mode, role, workspaceId || 'latest'].join(':');
}
export function savedAccess(mode, role, workspaceId) {
  return stored(roleKey(mode, role, workspaceId));
}
export function rememberAccess(mode, role, token) {
  const { workspaceId } = credential(token);
  save(roleKey(mode, role, workspaceId), token);
  save(roleKey(mode, role), token);
}
export function forgetAccess(mode, role, token) {
  const { workspaceId } = credential(token);
  save(roleKey(mode, role, workspaceId), null);
  if (savedAccess(mode, role) === token) save(roleKey(mode, role), null);
}
export function clearLegacyAccess() {
  save(legacyKey, null);
}

export function accessUrl(mode, role, { workspaceId, recordId, token, view } = {}) {
  const query = new URLSearchParams();
  if (workspaceId) query.set('workspace', workspaceId);
  if (recordId) query.set('review', recordId);
  if (!recordId && role === 'compliance' && view === 'rules') query.set('view', view);
  if (view === 'placement' && recordId || view === 'intake' && mode === 'demo' && role === 'marketing' && !recordId) query.set('view', view);
  const search = query.toString();
  const fragment = token ? '#session=' + encodeURIComponent(token) : '';
  return '/' + mode + (role ? '/' + role : '') + (search ? '?' + search : '') + fragment;
}

export function pageAccess() {
  const path = /^\/(demo|live)(?:\/(marketing|compliance))?\/?$/.exec(location.pathname);
  const query = new URLSearchParams(location.search);
  const fromLink = new URLSearchParams(location.hash.slice(1)).get('session');
  const legacy = !path && !fromLink ? stored(legacyKey) : null;
  const workspaceId = workspaceIdPattern.test(query.get('workspace')) ? query.get('workspace') : null;
  const recordId = recordIdPattern.test(query.get('review')) ? query.get('review') : null;
  const mode = path?.[1] || credential(fromLink || legacy)?.mode || (fromLink ? 'demo' : null);
  const role = path?.[2] || null;
  const token = fromLink || legacy || (role ? savedAccess(mode, role, workspaceId) : null);
  if (fromLink) history.replaceState(null, '', location.pathname + location.search);
  const view = !recordId && role==='compliance' && query.get('view')==='rules' ? 'rules' :
    recordId && query.get('view')==='placement' ? 'placement' :
    !recordId && mode==='demo' && role==='marketing' && query.get('view')==='intake' ? 'intake' : null;
  return { mode, role, workspaceId, recordId, token, view };
}
