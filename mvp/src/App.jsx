import { useEffect, useRef, useState } from 'react';
import Intake from './modules/intake/Intake.jsx';
import Queue from './modules/queue/Queue.jsx';
import Submission from './modules/approval/Approval.jsx';
import { Compare, Revise } from './modules/versions/Versions.jsx';
import { Placement, Placements } from './modules/affiliate/Affiliate.jsx';
import { Button, Icon, WorkspaceUi } from './ui.jsx';
import { canVerify, download, latest, openFollowup, readProof, request, roleNames } from './shared.js';

const tokenKey = 'clearpath-core-session-v1';
const pairsKey = 'clearpath-core-launcher-v1';
function stored(key) {
  try { return sessionStorage.getItem(key); } catch { return null; }
}
function save(key, value) {
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch {}
}
function initialToken() {
  const joined = new URLSearchParams(location.hash.slice(1)).get('session');
  if (!joined) return stored(tokenKey);
  save(tokenKey, joined);
  history.replaceState(null, '', location.pathname + location.search);
  return joined;
}
function initialPairs() {
  try { return JSON.parse(stored(pairsKey)); } catch { return null; }
}
const messages = {
  submit: 'Sent to Compliance.', claim: 'Review started.', request_changes: 'Sent back to Marketing.',
  revise: 'Revision sent to Compliance.', approve: 'Approval recorded.', observe_placement: 'Placement check saved.',
  hold_placement: 'Affiliate placement put on hold.', submit_correction: 'Correction sent to Compliance.',
  release_hold: 'Placement hold released and remediation closed.',
};
const placements = ['observe_placement', 'hold_placement', 'submit_correction', 'verify_correction', 'release_hold'];
const steps = [['file', 'Submit', 'Marketing adds creative and evidence.'], ['chat', 'Review', 'Compliance requests changes.'],
  ['compare', 'Revise', 'Marketing submits a new version.'], ['check', 'Approve', 'Compliance records its decision.'],
  ['link', 'Remediate', 'Compliance verifies affiliate corrections.']];

function Landing({ pairs, create, error, flash }) {
  function link(role) {
    return location.origin + location.pathname + '#session=' + encodeURIComponent(pairs[role]);
  }
  async function copy(role) {
    try { await navigator.clipboard.writeText(link(role)); flash('Session link copied.'); }
    catch { flash('Use the Open session link to join this workspace.'); }
  }
  return <div className="landing"><section className="hero"><div className="hero-copy">
    <h1>Marketing compliance review</h1>
    <p>Move creative from submission to approval. Keep affiliate placements on hold until Compliance verifies the correction.</p>
    {!pairs && <div className="hero-actions"><Button glyph="arrow" onClick={() => create(true)}>Start guided demo</Button>
      <Button variant="secondary" onClick={() => create(false)}>Create blank workspace</Button></div>}
    {error && <p className="landing-error" role="alert">{error}</p>}
    </div><ol className="how" aria-label="Review workflow">{steps.map(([glyph, title, detail]) =>
      <li key={title}><Icon name={glyph} /><div><strong>{title}</strong><small>{detail}</small></div></li>)}</ol></section>
    {pairs && <><div className="role-grid">{Object.entries(roleNames).map(([role, label]) =>
      <article className="panel role-card" key={role}><span className="callout-icon"><Icon name={role === 'marketing' ? 'file' : 'shield'} /></span>
        <h2>{label} session</h2><p>{role === 'marketing' ? 'Submit creative and respond to review feedback.' : 'Review creative and verify affiliate corrections.'}</p>
        <div className="form-actions"><a className="button primary" target="_blank" rel="noopener noreferrer" href={link(role)}>Open {label.toLowerCase()} <Icon name="arrow" /></a>
          <Button glyph="copy" variant="secondary" onClick={() => copy(role)}>Copy link</Button></div>
      </article>)}</div>
      <p className="link-note">Open both links in separate tabs to use the same workspace. Links expire after seven days.</p>
      <div className="form-actions"><Button variant="secondary" onClick={() => create(true)}>Start another guided demo</Button>
        <Button variant="bare" onClick={() => create(false)}>Create blank workspace</Button></div></>}
    <p className="link-note">Assessment workspace for fictional campaign content.</p>
  </div>;
}
function Sidebar({ screen, role, workspace, go, leave }) {
  const links = [
    ['queue', role === 'marketing' ? 'My submissions' : 'Review queue', 'queue', !['intake', 'placements', 'placement'].includes(screen)],
    ...(role === 'marketing' ? [['intake', 'New submission', 'plus', screen === 'intake']] : []),
    ['placements', 'Affiliate placements', 'link', ['placements', 'placement'].includes(screen)],
  ];
  return <aside id="sidebar"><nav aria-label="Workspace">
    {links.map(([target, label, glyph, active]) => <button key={target} type="button" className={'nav-button' + (active ? ' active' : '')}
      aria-current={active ? 'location' : undefined} onClick={() => go(target)}><Icon name={glyph} />{label}</button>)}</nav>
    <div className="sidebar-bottom"><small>Workspace {workspace}</small><Button variant="bare" onClick={() => leave()}>Leave session</Button></div></aside>;
}

export default function App() {
  const token = useRef(undefined);
  if (token.current === undefined) token.current = initialToken();
  const [pairs, setPairs] = useState(initialPairs);
  const [workspace, setWorkspace] = useState(null);
  const [loading, setLoading] = useState(Boolean(token.current));
  const [route, setRoute] = useState({ screen: 'queue', id: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [proof, setProof] = useState(null);
  const locked = useRef(false);
  const refreshing = useRef(false);
  const pending = useRef(null);
  const uploads = useRef(new WeakMap());
  const timer = useRef();
  const main = useRef();
  const dialog = useRef();

  function go(screen, id = null) {
    setRoute({ screen, id });
    if (main.current) main.current.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  function flash(message) {
    clearTimeout(timer.current);
    setToast(message);
    timer.current = setTimeout(() => setToast(''), 3900);
  }
  function leave(message = '') {
    token.current = null;
    pending.current = null;
    save(tokenKey, null);
    setWorkspace(null);
    setLoading(false);
    setError(message);
    go('queue');
  }
  async function refresh(announce = false) {
    if (!token.current || locked.current || refreshing.current) return;
    const activeToken = token.current;
    refreshing.current = true;
    try {
      const next = await request(activeToken, 'GET');
      if (activeToken !== token.current || locked.current) return;
      if (main.current?.querySelector('form')) {
        if (announce) flash('Return to the record before refreshing an open form.');
        return;
      }
      setWorkspace(current => JSON.stringify(current?.submissions) === JSON.stringify(next.submissions) ? current : next);
      if (announce) flash('Workspace refreshed.');
    } catch (failure) {
      if (activeToken !== token.current) return;
      if (failure.status === 401) leave(failure.message);
      else if (announce || loading) flash(failure.message);
    } finally {
      refreshing.current = false;
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
    const interval = setInterval(() => refresh(), 5000);
    const visible = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', visible);
      clearTimeout(timer.current);
    };
  }, []);

  useEffect(() => {
    if (!proof) return;
    if (!dialog.current.open) dialog.current.showModal();
    return () => URL.revokeObjectURL(proof.url);
  }, [proof]);

  async function run(operation) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    try { return await operation(); }
    catch (failure) {
      if (failure.status === 401) leave(failure.message);
      throw failure;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  async function create(sample) {
    setError('');
    try {
      await run(async () => {
        const links = await request(null, 'POST', { action: 'create', sample });
        setPairs(links);
        save(pairsKey, JSON.stringify(links));
      });
    } catch (failure) { setError(failure.message); }
  }
  function preflight(input) {
    return run(() => request(token.current, 'POST', { ...input, action: 'preflight' }));
  }
  function mutate(action, item, input, form) {
    return run(async () => {
      const command = { ...input, action };
      if (item) Object.assign(command, { id: item.id, revision: item.revision, version: latest(item).number });
      const file = form?.elements.proofFile?.files[0];
      if (file) {
        const previous = uploads.current.get(form);
        if (previous?.file === file) command.proofId = previous.id;
        else {
          const data = await readProof(file);
          const saved = await request(token.current, 'POST', { action: 'attach_proof', name: file.name, data });
          uploads.current.set(form, { file, id: saved.id });
          command.proofId = saved.id;
        }
      }
      const key = JSON.stringify(command);
      if (pending.current?.key !== key) pending.current = { key, id: crypto.randomUUID() };
      try {
        const next = await request(token.current, 'POST', { ...command, requestId: pending.current.id });
        pending.current = null;
        setWorkspace(next);
        go(action === 'revise' ? 'compare' : placements.includes(action) ? 'placement' : 'detail', next.selectedId);
        const selected = next.submissions.find(record => record.id === next.selectedId);
        const message = action === 'verify_correction'
          ? openFollowup(selected)?.stage === 'ready_for_release' ? 'Correction verified. The hold is still active.' : 'Correction returned to Marketing.'
          : action === 'finding_disposition' ? command.outcome === 'reopen' ? 'Finding reopened.' : 'Finding disposition recorded.' : messages[action];
        flash(message);
      } catch (failure) {
        if (failure.status && failure.status < 500) pending.current = null;
        throw failure;
      }
    });
  }
  async function openProof(id, preview) {
    try {
      const data = await request(token.current, 'GET', undefined, '/api/workspace?proof=' + encodeURIComponent(id));
      const bytes = Uint8Array.from(atob(data.data), character => character.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: data.type }));
      if (preview && data.type.startsWith('image/')) setProof({ url, name: data.name });
      else download(url, data.name);
    } catch (failure) {
      if (failure.status === 401) leave(failure.message);
      else flash(failure.message);
    }
  }

  const role = workspace?.role;
  const item = workspace?.submissions.find(entry => entry.id === route.id);
  const guided = item && (item.id === workspace.demoId || item.title === 'Personal loan landing page');
  const { screen } = route;
  let content;
  if (loading) content = <p role="status">Loading workspace…</p>;
  else if (!role && token.current) content = <div className="form-actions"><p>The workspace could not load.</p>
    <Button glyph="refresh" onClick={() => refresh(true)}>Try again</Button><Button variant="bare" onClick={() => leave()}>Leave session</Button></div>;
  else if (!role) content = <Landing pairs={pairs} create={create} error={error} flash={flash} />;
  else if (screen === 'intake' && role === 'marketing') content = <Intake back={() => go('queue')} />;
  else if (screen === 'placements') content = <Placements items={workspace.submissions} go={go} />;
  else if (screen === 'placement' && item && canVerify(item)) content = <Placement key={item.id} {...{ item, role, go, guided }} />;
  else if (screen === 'revise' && item?.status === 'changes_requested' && role === 'marketing') content = <Revise {...{ item, go, guided }} />;
  else if (screen === 'compare' && item?.versions.length > 1) content = <Compare key={item.id} {...{ item, go }} />;
  else if (item && screen !== 'queue') content = <Submission key={item.id + ':' + item.revision} {...{ item, role, go }} />;
  else content = <Queue workspace={workspace} go={go} />;

  return <WorkspaceUi.Provider value={{ busy, refresh, flash, openProof, preflight, mutate }}>
    <header id="top"><div className="brand-area"><button className="brand brand-button" type="button" onClick={() => go('queue')}>
      <span className="brand-mark"><Icon name="shield" /></span>ClearPath<span className="brand-light"> Financial</span></button>
      <span className="brand-separator" /><span className="brand-context">Marketing Compliance</span></div>
      {role && <div className="top-right"><span className="avatar">{roleNames[role][0]}</span><span className="persona">
        <strong>{roleNames[role]}</strong><small>Workspace {workspace.workspace}</small></span></div>}</header>
    <div className={'layout' + (!role ? ' full-width' : '')}>
      {role && <Sidebar {...{ screen, role, go, leave }} workspace={workspace.workspace} />}
      <main id="main" ref={main} tabIndex={-1}>{content}</main>
    </div>
    <div className="toast" role="status" hidden={!toast}>{toast}</div>
    <dialog id="proof-viewer" ref={dialog} aria-labelledby="proof-title" onClose={() => setProof(null)}>{proof &&
      <><div className="proof-dialog-head"><h2 id="proof-title">{proof.name}</h2>
        <form method="dialog"><button className="button secondary" type="submit">Close</button></form></div>
        <img src={proof.url} alt={'Creative proof: ' + proof.name} /></>}</dialog>
  </WorkspaceUi.Provider>;
}
