import { useState } from 'react';
import { Badge, Button, Field, Intro, Notice, Panel, Refresh, useWorkspaceUi } from '../../ui.jsx';
import { roleNames, timestamp } from '../../shared.js';
import { accessUrl } from '../../access.js';

const products = ['Personal loan', 'Credit card', 'Mortgage'];
const labels = { import: 'Import reviews', approve: 'Approve creative', assign: 'Reassign reviews',
  release: 'Release placement holds', rules: 'Manage and publish rules', manage: 'Manage team and access' };
const actions = { add_member: 'Added', edit_member: 'Updated', rotate_member: 'Replaced access for', revoke_member: 'Revoked access for' };

function Editor({ member, save, cancel }) {
  const [role, setRole] = useState(member.role || 'compliance');
  const permissions = role === 'marketing' ? ['import'] : ['approve', 'assign', 'release', 'rules', 'manage'];
  function submit(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    save(member.id ? 'edit_member' : 'add_member', { memberId: member.id, name: data.get('name'), role,
      products: data.getAll('products'), permissions: data.getAll('permissions'), available: data.has('available') });
  }
  return <Panel title={member.id ? 'Edit access' : 'Add a team member'}>
    <form onSubmit={submit} className="fields stack">
      <Field name="name" label="Full name" limit={64} required value={member.name} autoFocus />
      <label>Role<select value={role} onChange={e => setRole(e.target.value)}>
        <option value="marketing">Marketing</option><option value="compliance">Compliance</option></select></label>
      <fieldset><legend>Product access</legend>{products.map(product => <label key={product} className="check-field">
        <input name="products" type="checkbox" value={product} defaultChecked={!member.id || member.products.includes(product)} />{product}</label>)}</fieldset>
      <fieldset key={role}><legend>Permissions</legend>
        <small>{role === 'marketing' ? 'Can submit, revise and correct creative for selected products.' :
          'Can review assigned work, request changes, verify corrections and place holds.'}</small>
        {permissions.map(p => <label key={p} className="check-field">
          <input name="permissions" type="checkbox" disabled={member.id==="compliance" && p==="rules"} value={p} defaultChecked={member.permissions?.includes(p) ?? (p === 'approve')} />{labels[p]}</label>)}
        {role === 'compliance' && <label className="check-field"><input type="checkbox" name="available"
          defaultChecked={member.available ?? true} />Available for automatic assignment</label>}
      </fieldset>
      {role === 'compliance' && <small>Team managers can grant permissions and replace access links. Reserve this for trusted leads.</small>}
      {member.id && member.role !== role && <Notice>Changing roles invalidates the previous link.</Notice>}
      <div className="form-actions"><Button type="submit">{member.id ? 'Save changes' : 'Create access link'}</Button>
        <Button variant="bare" onClick={cancel}>Cancel</Button></div>
    </form></Panel>;
}

export default function Team({ workspace, workspaceId }) {
  const { mutate, flash } = useWorkspaceUi();
  const [edit, setEdit] = useState(null);
  const [invitation, setInvitation] = useState(null);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(null);
  function reset() { setEdit(null); setError(''); setConfirm(null); setInvitation(null); }
  async function save(action, data) {
    setError('');
    try {
      const result = await mutate(action, null, { ...data, teamRevision: edit?.teamRevision ?? confirm?.teamRevision ?? workspace.teamRevision });
      reset();
      if (result?.token) {
        const url = accessUrl(workspace.mode, result.user.role, { workspaceId, token: result.token });
        setInvitation({ name: result.user.name, url: new URL(url, location.origin).href });
      }
      window.scrollTo(0, 0);
    } catch (failure) { setError(failure.message); }
  }
  return <><Intro title="Team & access" detail="Set product access, decision authority and reviewer availability.">
    <Refresh /><Button data-guide="member" glyph="plus" onClick={() => { reset(); setEdit({}); }}>Add member</Button></Intro>
    {invitation && <div className="invite"><Notice tone="clear"><strong>Private access for {invitation.name}</strong>
      <p>Save this link now. Anyone with it can act as this member. Share it privately.</p>
      <div className="form-actions"><Button glyph="copy" onClick={async () => {
        try { await navigator.clipboard.writeText(invitation.url); flash('Access link copied.'); }
        catch { setError('Select the private link below and copy it manually.'); }
      }}>Copy access link</Button><Button variant="bare" onClick={reset}>Done</Button></div>
      <details><summary>Show private link</summary><input aria-label="Private link" readOnly value={invitation.url} onFocus={e => e.target.select()} /></details>
    </Notice></div>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {confirm && <div className="invite"><Notice><strong>{confirm.revoke ? 'Revoke access' : 'Replace link'} for {confirm.member.name}?</strong>
      <p>The existing link stops working immediately. {confirm.revoke ? 'Their open reviews become unassigned.' : 'Save the replacement to share privately.'}</p>
      <div className="form-actions"><Button onClick={() => save(confirm.revoke ? 'revoke_member' : 'rotate_member', { memberId: confirm.member.id })}>
        {confirm.revoke ? 'Confirm revocation' : 'Create replacement'}</Button><Button variant="bare" onClick={reset}>Cancel</Button></div></Notice></div>}
    <div className={edit ? 'detail-grid team-editor' : 'column'}>
      <div className="column"><Panel title={'Members · ' + workspace.members.filter(m => m.active).length + ' active'}>
        {workspace.members.map(m => <article key={m.id} className="member-line">
          <div><div className="member-heading"><strong>{m.name}{m.id === workspace.me.id && ' (you)'}</strong>
            <Badge color={m.active ? 'teal' : 'rose'}>{m.active ? roleNames[m.role] : 'Revoked'}</Badge></div>
            <small>{m.products.join(' · ')}</small>
            <small>{m.permissions.map(p => labels[p]).join(' · ') || 'Base permissions'}</small>
            {m.active && m.role === 'compliance' && <small>{m.load} open · {m.available ? 'Auto-assignment on' : 'Manual assignment only'}</small>}
          </div>
          {(m.id !== 'compliance' || m.id === workspace.me.id) && <div className="form-actions">
            {m.active && <Button variant="secondary" onClick={() => { reset(); setEdit({ ...m, teamRevision: workspace.teamRevision }); window.scrollTo(0, 0); }}>Edit</Button>}
            <Button variant="bare" onClick={() => { reset(); setConfirm({ teamRevision: workspace.teamRevision, member: m }); window.scrollTo(0, 0); }}>{m.active ? 'Replace link' : 'Restore access'}</Button>
            {m.active && m.id !== workspace.me.id && <Button variant="bare" onClick={() => { reset(); setConfirm({ teamRevision: workspace.teamRevision, member: m, revoke: true }); window.scrollTo(0, 0); }}>Revoke</Button>}
          </div>}
        </article>)}</Panel>
        {!edit && <Panel title="Recent access changes">{!workspace.teamLog.length && <p>Changes to team access will appear here.</p>}
          {[...workspace.teamLog].reverse().map((e, i) => <div className="member-line" key={i}>
            <strong>{actions[e.action]} {e.after.name}</strong><small>{e.by} · {timestamp(e.at)}</small></div>)}</Panel>}
      </div>{edit && <Editor key={edit.id || 'new'} member={edit} save={save} cancel={reset} />}
    </div></>;
}
