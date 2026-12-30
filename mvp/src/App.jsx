import { useEffect, useRef, useState } from 'react';
import Analytics from './modules/analytics/Analytics.jsx';
import Notifications from './modules/notifications/Notifications.jsx';
import Guide, { rememberGuide } from './modules/guide/Guide.jsx';
import Rules from './modules/rules/Rules.jsx';
import Team from './modules/team/Team.jsx';
import Imports from './modules/imports/Imports.jsx';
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
  ai_disposition: 'AI disposition saved.', reject: 'Submission rejected.', withdraw: 'Submission withdrawn.', reopen: 'Review reopened.',
  assign: 'Reviewer updated.', submit: 'Sent to Compliance.', claim: 'Review started.', request_changes: 'Sent back to Marketing.',
  revise: 'Revision sent to Compliance.', approve: 'Approval recorded.', observe_placement: 'Placement check saved.',
  hold_placement: 'Affiliate placement put on hold.', submit_correction: 'Correction sent to Compliance.',
  release_hold: 'Placement hold released and remediation closed.',
};
const placements = ['observe_placement', 'hold_placement', 'submit_correction', 'verify_correction', 'release_hold'];
function Sidebar({ unread, me, screen, role, workspace, mode, workspaceId, go, leave }) {
  const links = [
    ['queue', role === 'marketing' ? 'My submissions' : 'Review queue', 'queue', !['analytics', 'notifications', 'intake', 'placements', 'placement', 'team', 'rules', 'imports'].includes(screen)],
    ...(role === 'marketing' ? [['intake', 'New submission', 'plus', screen === 'intake']] : []),
    ['notifications', 'Notifications', 'bell', screen === 'notifications'],
    ...(role === 'compliance' ? [['analytics', 'Analytics', 'chart', screen === 'analytics']] : []),
    ...(me.permissions.includes('import') ? [['imports', 'Import reviews', 'file', screen === 'imports']] : []),
    ...(me.permissions.includes('rules') ? [['rules', 'Rule management', 'rules', screen === 'rules']] : []),
    ...(me.permissions.includes('manage') ? [['team', 'Team & access', 'shield', screen === 'team']] : []),
    ['placements', 'Affiliate placements', 'link', ['placements', 'placement'].includes(screen)],
  ];
  const other = role === 'marketing' ? 'compliance' : 'marketing';
  return <aside id="sidebar"><nav aria-label="Workspace">
    {links.map(([target, label, glyph, active]) => <button data-guide={target} key={target} type="button" className={'nav-button' + (active ? ' active' : '')}
      aria-current={active ? 'location' : undefined} onClick={() => go(target)}><Icon name={glyph} />{label}{target==='notifications' && unread>0 && <span className="op-count">{unread}</span>}</button>)}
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
  const [route, setRoute] = useState({ screen: entry.view || (entry.recordId ? 'detail' : 'queue'), id: entry.recordId });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [proof, setProof] = useState(null);
  const locked = useRef(false);
  const sequence = useRef(0);
  const fetching = useRef(null);
  const [filters, setFilters] = useState({ page: 1 });
  const latestState = useRef({});
  latestState.current = { route, filters, workspace };
  const pending = useRef(null);
  const uploads = useRef(new WeakMap());
  const timer = useRef();
  const main = useRef();
  const guideRef = useRef();
  const dialog = useRef();

  function go(screen, id = null) {
    sequence.current++;
    setRoute({ screen, id });
    if (['analytics','notifications','placements'].includes(screen)) setFilters({ page: 1 });
    if (screen === 'queue' && !route.id) setFilters({ page: 1 });
    if (validated.current) {
      const { mode, role, workspaceId } = validated.current;
      history.replaceState(null, '', accessUrl(mode, role, { workspaceId, recordId: id, view: screen }));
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
    setProof(null);
    dialog.current?.close();
    setWorkspace(null);
    setLoading(false);
    setError(message);
  }
  function leave() {
    const mode = validated.current?.mode || entry.mode;
    endSession();
    location.assign(accessUrl(mode));
  }
  async function refresh(announce = false, poll = false) {
    if (!token.current || locked.current) return;
    if (poll && fetching.current) return;
    if (poll && latestState.current.route.id && latestState.current.route.id !== latestState.current.workspace?.selectedId) return;
    const activeToken = token.current;
    const seq = ++sequence.current;
    fetching.current = seq;
    const state = latestState.current;
    const params = new URLSearchParams(state.filters);
    if (state.route.id) params.set('review', state.route.id);
    if (state.route.screen === 'placements') params.set('list', 'placements');
    if (state.route.screen === 'rules') params.set('list','rules');
    if (state.route.screen === 'analytics') params.set('list','analytics');
    if (poll && state.workspace) {
      params.set('since', state.workspace.generation);
      params.set('day',state.workspace.today);
    }
    try {
      const scope = credential(activeToken);
      if (!scope || scope.mode !== entry.mode || (entry.workspaceId && scope.workspaceId !== entry.workspaceId)) {
        endSession('Use the access link for this workspace.');
        return;
      }
      const next = await request(activeToken, 'GET', undefined, '/api/workspace?' + params);
      if (sequence.current !== seq || next.unchanged) return;
      if (activeToken !== token.current || locked.current) return;
      if (state.route.id && next.selectedId !== state.route.id) throw new Error('Could not open that submission.');
      if (entry.role && next.role !== entry.role) {
        endSession('This link grants ' + roleNames[next.role] + ' access. Use a ' + roleNames[entry.role] + ' access link for this page.');
        return;
      }
      if (!validated.current) {
        validated.current = { ...scope, role: next.role };
        rememberAccess(next.mode, next.role, activeToken);
        clearLegacyAccess();
        history.replaceState(null, '', accessUrl(next.mode, next.role, { workspaceId: scope.workspaceId, recordId: entry.recordId, view:entry.view }));
      }
      if (poll && state.workspace?.teamRevision === next.teamRevision) {
        if (main.current?.querySelector('form')) return;
        // A status update can reorder the queue under the pointer. Keep the visible
        // records in place until the next explicit navigation or refresh.
        if (['queue', 'placements'].includes(state.route.screen)) {
          const positions = new Map(state.workspace.submissions.map((r, i) => [r.id, i]));
          if (next.submissions.some(r => !positions.has(r.id)) || positions.size !== next.submissions.length) {
            if (main.current?.querySelector('.record-link:hover, .record-link:focus-visible, tbody:hover')) return;
          } else {
            next.submissions.sort((a, b) => positions.get(a.id) - positions.get(b.id));
          }
        }
      }
      setWorkspace(next);
      if (announce) flash('Workspace refreshed.');
    } catch (failure) {
      if (activeToken !== token.current || sequence.current !== seq) return;
      if (failure.status === 403 && state.route.screen === 'rules') {
        flash('Rule management requires Compliance access for this workspace.');
        go('queue');
        return;
      }
      if (failure.status === 404 && state.route.id) {
        flash(failure.message);
        go('queue');
        return;
      }
      if (failure.status === 401) endSession(failure.message);
      else if (!poll) flash(failure.message);
    } finally {
      if (fetching.current === seq) fetching.current = null;
      if (sequence.current === seq) setLoading(false);
    }
  }

  useEffect(() => {
    if (token.current) refresh();
  }, [route.id, route.screen, filters]);

  useEffect(() => {
    const interval = setInterval(() => { if (!document.hidden) refresh(false, true); }, 5000);
    const visible = () => { if (!document.hidden) refresh(false, true); };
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
    sequence.current++;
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
  async function create(fields, practice = false) {
    setError('');
    try {
      return await run(async () => {
        const created = await request(null, 'POST', { action: 'create', mode: entry.mode, ...fields });
        for (const role of Object.keys(roleNames)) rememberAccess(created.mode, role, created[role]);
        if (['queue','rules'].includes(practice) && created.mode === 'demo') {
          location.assign(accessUrl('demo','compliance',{workspaceId:created.id,token:created.compliance,view:practice}));
        } else if (practice && created.mode === 'demo') {
          rememberGuide(created.id, 'practice');
          location.assign(accessUrl('demo', 'marketing', { workspaceId: created.id, token: created.marketing, view:'intake' }));
        } else setLinks(created);
        return true;
      });
    } catch (failure) {
      setError(failure.message);
      return false;
    }
  }
  function api(input) {
    return run(() => request(token.current, 'POST', input));
  }
  async function attachProof(command, form) {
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
  }
  function preflight(input, form) {
    return run(async () => {
      const command = { ...input, action: 'preflight' };
      await attachProof(command, form);
      return request(token.current, 'POST', command);
    });
  }
  function mutate(action, item, input, form) {
    return run(async () => {
      const command = { ...input, action };
      if (item) Object.assign(command, { id: item.id, revision: item.revision, version: latest(item).number });
      await attachProof(command, form);
      const key = JSON.stringify(command);
      if (pending.current?.key !== key) pending.current = { key, id: crypto.randomUUID() };
      try {
        const next = await request(token.current, 'POST', { ...command, requestId: pending.current.id });
        pending.current = null;
        const { token: access, user, ruleId, rulePreview, ...clean } = next;
        setWorkspace(clean);
        if (action.endsWith('_rule')) return { library:clean.ruleLibrary, ruleId:ruleId || input.ruleId, rulePreview };
        if (action === 'bulk' || action === 'acknowledge') {
          if (action === 'bulk') setFilters(current=>({...current}));
          flash(action==='bulk' ? 'Queue updated.' : 'Notifications updated.');
          return;
        }
        if (action.endsWith('_member')) {
          if (user?.id === clean.me.id) {
            token.current = access;
            rememberAccess(clean.mode, clean.role, access);
          }
          flash('Team access updated.');
          return { token: access, user };
        }
        if (action === 'import_reviews') {
          go('queue');
          flash(next.imported + ' imported into the review queue.');
          return;
        }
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
  async function loadProof(id) {
      const data = await request(token.current, 'GET', undefined, '/api/workspace?proof=' + encodeURIComponent(id));
      const bytes = Uint8Array.from(atob(data.data), character => character.charCodeAt(0));
      return {url:URL.createObjectURL(new Blob([bytes], { type: data.type })),data};
  }
  async function openProof(id, preview) {
    try {
      const {url,data} = await loadProof(id);
      if (preview && data.type.startsWith('image/')) setProof({ url, name: data.name });
      else download(url, data.name);
    } catch (failure) {
      if (failure.status === 401) endSession(failure.message);
      else flash(failure.message);
    }
  }

  const role = workspace?.role;
  const item = workspace?.submissions.find(entry => entry.id === route.id && entry.activity);
  const listProps = { workspace, filters, setFilters, go };
  const mode = workspace?.mode || entry.mode;
  const workspaceId = validated.current?.workspaceId;
  const handoff = item && <Handoff {...{ mode, role, workspaceId, flash }} recordId={item.id} placement={!!openFollowup(item)} />;
  const guided = mode === 'demo' && item && (item.id === workspace.demoId || item.title === 'Personal loan landing page');
  const { screen } = route;
  const practice = () => create({ sample: false }, true);
  let content;
  if (loading) content = <p role="status">Loading workspace…</p>;
  else if (!role && token.current) content = <div className="form-actions"><p>The workspace could not load.</p>
    <Button glyph="refresh" onClick={() => refresh(true)}>Try again</Button><Button variant="bare" onClick={() => leave()}>Leave session</Button></div>;
  else if (!role && entry.role) content = <RoleAccess {...entry} error={error} />;
  else if (!role && mode) content = <WorkspaceLauncher {...{ mode, links, create, practice, error, flash }} />;
  else if (!role) content = <Portal error={error} start={path=>create({mode:'demo',sample:path!=='tour'},path)} />;
  else if (route.id && !item) content = <div className="form-actions"><p role="status">Opening submission…</p>
    <Button variant="bare" onClick={() => refresh(true)}>Retry</Button><Button variant="bare" onClick={() => go('queue')}>Back to queue</Button></div>;
  else if (screen === 'analytics' && role === 'compliance') content = <Analytics {...listProps} />;
  else if (screen === 'notifications') content = <Notifications workspace={workspace} go={go} />;
  else if (screen === 'rules' && workspace.me.permissions.includes('rules')) content = <Rules workspace={workspace} />;
  else if (screen === 'team' && workspace.me.permissions.includes('manage')) content = <Team {...{ workspace, workspaceId }} />;
  else if (screen === 'imports' && workspace.me.permissions.includes('import')) content = <Imports go={go} demo={mode === 'demo'} />;
  else if (screen === 'intake' && role === 'marketing') content = <Intake demo={mode === 'demo'} back={() => go('queue')} />;
  else if (screen === 'placements') content = <Placements items={workspace.submissions} {...listProps} />;
  else if (screen === 'placement' && item && canVerify(item)) content = <Placement key={item.id} {...{ item, role, go, guided }} />;
  else if (screen === 'revise' && item?.status === 'changes_requested' && role === 'marketing') content = <Revise {...{ item, go, guided }} />;
  else if (screen === 'compare' && item?.versions.length > 1) content = <Compare key={item.id} {...{ item, go }} handoff={role==='marketing' && item.status==='resubmitted' ? handoff : null} />;
  else if (item && screen !== 'queue') content = <Submission key={item.id + ':' + item.revision} {...{ item, role, go }}
    handoff={handoff} />;
  else content = <>
    {route.id && !item && <p className="notice-box warn unavailable-record" role="status">This submission is unavailable in your workspace.</p>}
    <Queue {...listProps} />
  </>;

  return <WorkspaceUi.Provider value={{ workspace, workspaceId, api, busy, refresh, flash, loadProof, openProof, preflight, mutate, openReview: () => guideRef.current?.review() }}>
    <header id="top"><div className="brand-area"><button className="brand brand-button" type="button" onClick={() => role ? go('queue') : location.assign('/')}>
      <span className="brand-mark"><Icon name="shield" /></span>ClearPath<span className="brand-light"> Financial</span></button>
      <span className="brand-separator" /><span className="brand-context">Marketing Compliance</span></div>
      <div className="top-right">
        {mode && <a className="environment-label" href={accessUrl(mode)}>{mode === 'demo' ? 'Demo' : 'Live'}</a>}
        {role && <><span className="avatar">{roleNames[role][0]}</span><span className="persona">
          <strong>{workspace.me.name}</strong><small>{roleNames[role]} · {workspace.name}</small></span></>}
      </div></header>
    <div className={'layout' + (!role ? ' full-width' : '')}>
      {role && <Sidebar unread={workspace.unread} me={workspace.me} {...{ screen, role, go, leave, mode, workspaceId }} workspace={workspace.name} />}
      <main id="main" ref={main} tabIndex={-1}>{content}</main>
    </div>
    {!loading && <Guide ref={guideRef} key={workspaceId || 'launcher'} {...{ workspace, workspaceId, item, screen, mode, guided, busy }}
      access={entry.role} linksReady={Boolean(links)} />}
    <div className="toast"  role="status" hidden={!toast}>{toast}</div>
    <dialog id="proof-viewer" ref={dialog} aria-labelledby="proof-title" onClose={() => setProof(null)}>{proof &&
      <><div className="proof-dialog-head"><h2 id="proof-title">{proof.name}</h2>
        <form method="dialog"><button className="button secondary" type="submit">Close</button></form></div>
        <img src={proof.url} alt={'Creative proof: ' + proof.name} /></>}</dialog>
  </WorkspaceUi.Provider>;
}
