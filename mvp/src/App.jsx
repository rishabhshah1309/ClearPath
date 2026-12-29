import { useEffect, useRef, useState } from 'react';
import Intake from './modules/intake/Intake.jsx';
import Queue from './modules/queue/Queue.jsx';
import Submission from './modules/approval/Approval.jsx';
import { Compare, Revise } from './modules/versions/Versions.jsx';
import { Placement, Placements } from './modules/affiliate/Affiliate.jsx';
import { Button, Icon, WorkspaceUi } from './ui.jsx';
import { accessUrl, clearLegacyAccess, credential, forgetAccess, pageAccess, rememberAccess } from './access.js';
import { Handoff, Portal, RoleAccess, WorkspaceLauncher } from './WorkspaceAccess.jsx';
import { canVerify, download, latest, openFollowup, readProof, request, roleNames } from './shared.js';

const messages = {
  submit: 'Sent to Compliance.', claim: 'Review started.', request_changes: 'Sent back to Marketing.',
  revise: 'Revision sent to Compliance.', approve: 'Approval recorded.', observe_placement: 'Placement check saved.',
  hold_placement: 'Affiliate placement put on hold.', submit_correction: 'Correction sent to Compliance.',
  release_hold: 'Placement hold released and remediation closed.',
};
const placements = ['observe_placement', 'hold_placement', 'submit_correction', 'verify_correction', 'release_hold'];
function Sidebar({ screen, role, workspace, mode, workspaceId, go, leave }) {
  const links = [
    ['queue', role === 'marketing' ? 'My submissions' : 'Review queue', 'queue', !['intake', 'placements', 'placement'].includes(screen)],
    ...(role === 'marketing' ? [['intake', 'New submission', 'plus', screen === 'intake']] : []),
    ['placements', 'Affiliate placements', 'link', ['placements', 'placement'].includes(screen)],
  ];
  const other = role === 'marketing' ? 'compliance' : 'marketing';
  return <aside id="sidebar"><nav aria-label="Workspace">
    {links.map(([target, label, glyph, active]) => <button key={target} type="button" className={'nav-button' + (active ? ' active' : '')}
      aria-current={active ? 'location' : undefined} onClick={() => go(target)}><Icon name={glyph} />{label}</button>)}
    </nav><div className="sidebar-bottom"><strong>{workspace}</strong>
    <a className="role-navigation" href={accessUrl(mode, other, { workspaceId })}><Icon name="arrow" />{roleNames[other]} workspace</a>
    <a className="role-navigation" href={accessUrl(mode)}>Workspace setup</a><Button variant="bare" onClick={() => leave()}>Leave session</Button></div></aside>;
}

export default function App() {
  const [entry] = useState(pageAccess);
  const token = useRef(entry.token);
  const validated = useRef(null);
  const [links, setLinks] = useState(null);
  const [workspace, setWorkspace] = useState(null);
  const [loading, setLoading] = useState(Boolean(token.current));
  const [route, setRoute] = useState({ screen: entry.recordId ? 'detail' : 'queue', id: entry.recordId });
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
    if (validated.current) {
      const { mode, role, workspaceId } = validated.current;
      history.replaceState(null, '', accessUrl(mode, role, { workspaceId, recordId: id }));
    }
    if (main.current) main.current.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  function flash(message) {
    clearTimeout(timer.current);
    setToast(message);
    timer.current = setTimeout(() => setToast(''), 3900);
  }
  function endSession(message = '') {
    const session = validated.current;
    if (session && token.current) forgetAccess(session.mode, session.role, token.current);
    validated.current = null;
    token.current = null;
    pending.current = null;
    clearLegacyAccess();
    setWorkspace(null);
    setLoading(false);
    setError(message);
  }
  function leave() {
    const mode = validated.current?.mode || entry.mode;
    endSession();
    location.assign(accessUrl(mode));
  }
  async function refresh(announce = false) {
    if (!token.current || locked.current || refreshing.current) return;
    const activeToken = token.current;
    refreshing.current = true;
    try {
      const scope = credential(activeToken);
      if (!scope || scope.mode !== entry.mode || (entry.workspaceId && scope.workspaceId !== entry.workspaceId)) {
        endSession('Use the access link for this workspace.');
        return;
      }
      const next = await request(activeToken, 'GET');
      if (activeToken !== token.current || locked.current) return;
      if (entry.role && next.role !== entry.role) {
        endSession('This link grants ' + roleNames[next.role] + ' access. Use a ' + roleNames[entry.role] + ' access link for this page.');
        return;
      }
      if (!validated.current) {
        validated.current = { ...scope, role: next.role };
        rememberAccess(next.mode, next.role, activeToken);
        clearLegacyAccess();
        history.replaceState(null, '', accessUrl(next.mode, next.role, { workspaceId: scope.workspaceId, recordId: entry.recordId }));
      }
      if (main.current?.querySelector('form') && validated.current && main.current.querySelector('.workspace-name') === null) {
        if (announce) flash('Return to the record before refreshing an open form.');
        return;
      }
      setWorkspace(current => JSON.stringify(current?.submissions) === JSON.stringify(next.submissions) ? current : next);
      if (announce) flash('Workspace refreshed.');
    } catch (failure) {
      if (activeToken !== token.current) return;
      if (failure.status === 401) endSession(failure.message);
      else if (announce || loading) flash(failure.message);
    } finally {
      refreshing.current = false;
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
    const interval = setInterval(() => { if (!document.hidden) refresh(); }, 5000);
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
      if (failure.status === 401) endSession(failure.message);
      throw failure;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  async function create(fields) {
    setError('');
    try {
      return await run(async () => {
        const created = await request(null, 'POST', { action: 'create', mode: entry.mode, ...fields });
        for (const role of Object.keys(roleNames)) rememberAccess(entry.mode, role, created[role]);
        setLinks(created);
        return true;
      });
    } catch (failure) {
      setError(failure.message);
      return false;
    }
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
      if (failure.status === 401) endSession(failure.message);
      else flash(failure.message);
    }
  }

  const role = workspace?.role;
  const item = workspace?.submissions.find(entry => entry.id === route.id);
  const mode = workspace?.mode || entry.mode;
  const workspaceId = validated.current?.workspaceId;
  const guided = mode === 'demo' && item && (item.id === workspace.demoId || item.title === 'Personal loan landing page');
  const { screen } = route;
  let content;
  if (loading) content = <p role="status">Loading workspace…</p>;
  else if (!role && token.current) content = <div className="form-actions"><p>The workspace could not load.</p>
    <Button glyph="refresh" onClick={() => refresh(true)}>Try again</Button><Button variant="bare" onClick={() => leave()}>Leave session</Button></div>;
  else if (!role && entry.role) content = <RoleAccess {...entry} error={error} />;
  else if (!role && mode) content = <WorkspaceLauncher {...{ mode, links, create, error, flash }} />;
  else if (!role) content = <Portal />;
  else if (screen === 'intake' && role === 'marketing') content = <Intake demo={mode === 'demo'} back={() => go('queue')} />;
  else if (screen === 'placements') content = <Placements items={workspace.submissions} go={go} />;
  else if (screen === 'placement' && item && canVerify(item)) content = <Placement key={item.id} {...{ item, role, go, guided }} />;
  else if (screen === 'revise' && item?.status === 'changes_requested' && role === 'marketing') content = <Revise {...{ item, go, guided }} />;
  else if (screen === 'compare' && item?.versions.length > 1) content = <Compare key={item.id} {...{ item, go }} />;
  else if (item && screen !== 'queue') content = <Submission key={item.id + ':' + item.revision} {...{ item, role, go }}
    handoff={<Handoff {...{ mode, role, workspaceId, flash }} recordId={item.id} />} />;
  else content = <>
    {route.id && !item && <p className="notice-box warn unavailable-record" role="status">This submission is unavailable in your workspace.</p>}
    <Queue workspace={workspace} go={go} />
  </>;

  return <WorkspaceUi.Provider value={{ busy, refresh, flash, openProof, preflight, mutate }}>
    <header id="top"><div className="brand-area"><button className="brand brand-button" type="button" onClick={() => role ? go('queue') : location.assign('/')}>
      <span className="brand-mark"><Icon name="shield" /></span>ClearPath<span className="brand-light"> Financial</span></button>
      <span className="brand-separator" /><span className="brand-context">Marketing Compliance</span></div>
      <div className="top-right">
        {mode && <a className="environment-label" href={accessUrl(mode)}>{mode === 'demo' ? 'Demo' : 'Live'}</a>}
        {role && <><span className="avatar">{roleNames[role][0]}</span><span className="persona">
          <strong>{roleNames[role]}</strong><small>{workspace.name}</small></span></>}
      </div></header>
    <div className={'layout' + (!role ? ' full-width' : '')}>
      {role && <Sidebar {...{ screen, role, go, leave, mode, workspaceId }} workspace={workspace.name} />}
      <main id="main" ref={main} tabIndex={-1}>{content}</main>
    </div>
    <div className="toast" role="status" hidden={!toast}>{toast}</div>
    <dialog id="proof-viewer" ref={dialog} aria-labelledby="proof-title" onClose={() => setProof(null)}>{proof &&
      <><div className="proof-dialog-head"><h2 id="proof-title">{proof.name}</h2>
        <form method="dialog"><button className="button secondary" type="submit">Close</button></form></div>
        <img src={proof.url} alt={'Creative proof: ' + proof.name} /></>}</dialog>
  </WorkspaceUi.Provider>;
}
