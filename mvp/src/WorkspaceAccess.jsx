import { useState } from 'react';
import { accessUrl, credential, savedAccess } from './access.js';
import { roleNames } from './shared.js';
import { Button, Field, Icon, Panel } from './ui.jsx';

const roles = Object.entries(roleNames);
const portal = {
  demo: { title: 'Guided demo', description: 'Run the full review with sample campaigns and both role links.', link: 'Open demo', glyph: 'file' },
  live: { title: 'Live workspace', description: 'Store campaign submissions, creative files, and audit history in a private workspace.', link: 'Open live workspace', glyph: 'shield' },
};
const steps = [
  ['file', 'Marketing submits', 'Collect creative and supporting evidence.'],
  ['shield', 'Compliance reviews', 'Resolve findings and approve a specific version.'],
  ['link', 'Teams remediate', 'Verify affiliate corrections before releasing a hold.'],
];

export function Portal() {
  return <div className="landing"><section className="hero">
    <div className="hero-copy"><h1>Marketing compliance review</h1>
      <p>Review campaign creative, record decisions, and verify live affiliate placements.</p>
      <a className="button primary hero-actions" data-guide="tour" href="/demo?walkthrough=1"><Icon name="guide" />Try the walkthrough</a></div>
    <ol className="how" aria-label="Review workflow">{steps.map(([glyph, title, detail]) =>
      <li key={title}><Icon name={glyph} /><div><strong>{title}</strong><small>{detail}</small></div></li>)}</ol>
  </section><div className="role-grid">{Object.entries(portal).map(([mode, entry]) =>
    <article key={mode} className="panel role-card"><span className="callout-icon"><Icon name={entry.glyph} /></span>
      <h2>{entry.title}</h2><p>{entry.description}</p>
      <a className={'button ' + (mode === 'live' ? 'primary' : 'secondary')} href={accessUrl(mode)}>{entry.link}<Icon name="arrow" /></a>
    </article>)}</div></div>;
}

function RoleLinks({ mode, links, flash }) {
  const draft = mode === 'demo';
  return <><div className="role-grid">{roles.map(([role, label]) => {
    const href = accessUrl(mode, role, { workspaceId: links.id, token: links[role] });
    return <article data-guide={role} className="panel role-card" key={role}>
      <span className="callout-icon"><Icon name={role === 'marketing' ? 'file' : 'shield'} /></span><h2>{label} session</h2>
      <p>{role === 'marketing' ? 'Submit creative and respond to review feedback.' : 'Review creative and verify affiliate corrections.'}</p>
      <div className="form-actions"><a className="button primary" href={href}>Open {label.toLowerCase()}<Icon name="arrow" /></a>
        <Button variant="secondary" glyph="copy" onClick={async () => {
          try { await navigator.clipboard.writeText(new URL(href, location.origin).href); flash(label + ' link copied.'); }
          catch { flash('Use the Open ' + label.toLowerCase() + ' link.'); }
        }}>Copy {label.toLowerCase()} access link</Button></div>
    </article>;
  })}</div><p className="link-note">{draft
    ? 'Open either role or use both links in separate tabs. Demo access expires after seven days.'
    : 'Save each link privately for its named owner. Use Team & access in Compliance to add more members.'}</p></>;
}

export function WorkspaceLauncher({ mode, links, create, practice, error, flash }) {
  const demo = mode === 'demo';
  const [creatingNew, setCreatingNew] = useState(false);
  return <div className="landing"><section className="workspace-lead">
    <a className="back" href="/">← ClearPath home</a>
    <h1>{demo ? 'Guided demo' : 'Live workspace'}</h1>
    <p>{demo ? 'Practice the review workflow with fictional submissions. Demo workspaces expire after seven days.'
      : 'Submit campaign creative and supporting files. The workspace retains submissions, versions, and review history.'}</p>
  </section>
    {links && !creatingNew ? <><h2>{links.name}</h2><RoleLinks {...{ mode, links, flash }} />
      <Button variant="bare" glyph="plus" onClick={() => setCreatingNew(true)}>Set up another workspace</Button></>
      : demo ? <><section className="practice-banner"><div><span className="eyebrow">INTERACTIVE WALKTHROUGH</span>
        <h2>Take a campaign from draft to release</h2><p>Practice both roles with sample creative. Follow the highlights through review, a revision and an affiliate correction.</p></div>
        <Button data-guide="practice" glyph="guide" onClick={practice}>Start walkthrough</Button>
      </section><div className="form-actions">
        <Button glyph="arrow" onClick={async () => { if (await create({ sample: true })) setCreatingNew(false); }}>Start guided demo</Button>
        <Button variant="secondary" onClick={async () => { if (await create({ sample: false })) setCreatingNew(false); }}>Create blank demo</Button>
      </div></> : <Panel title="Set up a live workspace">
        <form className="fields stack workspace-name" onSubmit={async event => {
          event.preventDefault();
          const fields = Object.fromEntries(new FormData(event.currentTarget));
          if (await create(fields)) setCreatingNew(false);
        }}><Field label="Workspace name" name="name" required limit={80} placeholder="e.g. ClearPath Marketing" />
          <div className="fields"><Field label="Marketing lead" name="marketer" placeholder="Full name" required limit={64} />
            <Field label="Compliance lead" name="reviewer" placeholder="Full name" required limit={64} /></div>
          <small>The Compliance lead manages team access and assignments. Save each private link for its named owner.</small>
          <Button type="submit" glyph="plus">Create live workspace</Button></form>
      </Panel>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {!links && <Panel title="Already have workspace access?"><div className="form-actions">{roles.map(([role, label]) =>
      <a className="button secondary" key={role} href={accessUrl(mode, role)}>{savedAccess(mode, role) ? 'Resume ' : 'Open '}{label}</a>)}</div></Panel>}
  </div>;
}

export function RoleAccess({ mode, role, workspaceId, recordId, error }) {
  const [message, setMessage] = useState('');
  function join(event) {
    event.preventDefault();
    let url;
    try { url = new URL(event.currentTarget.elements.invitation.value.trim(), location.origin); }
    catch { setMessage('Enter the complete ' + roleNames[role] + ' access link.'); return; }
    const token = new URLSearchParams(url.hash.slice(1)).get('session');
    const scope = credential(token);
    if (url.origin !== location.origin || scope?.mode !== mode || (workspaceId && workspaceId !== scope.workspaceId)) {
      setMessage('Use the ' + roleNames[role] + ' access link for this workspace.');
      return;
    }
    history.replaceState(null, '', accessUrl(mode, role, { workspaceId: scope.workspaceId, recordId, token }));
    location.reload();
  }
  return <div className="landing"><section className="workspace-lead"><a className="back" href={accessUrl(mode)}>← Workspace setup</a>
    <h1>{roleNames[role]} workspace</h1><p>{recordId ? 'Open this submission with your workspace’s ' + roleNames[role] + ' access link.'
      : 'Use the access link shared for your role.'}</p></section>
    <Panel title={'Open ' + roleNames[role] + ' access'}><form className="fields stack workspace-name" onSubmit={join}>
      <Field label="Access link" name="invitation" type="password" required limit={500} autoComplete="off" />
      {(message || error) && <p className="form-error" role="alert">{message || error}</p>}
      <Button type="submit" glyph="arrow">Continue to {roleNames[role]}</Button>
    </form></Panel></div>;
}

export function Handoff({ mode, role, workspaceId, recordId, flash }) {
  const target = role === 'marketing' ? 'compliance' : 'marketing';
  const label = roleNames[target];
  const href = accessUrl(mode, target, { workspaceId, recordId });
  async function copy() {
    try { await navigator.clipboard.writeText(new URL(href, location.origin).href); flash('Review link copied.'); }
    catch { flash('Open the review and copy its address.'); }
  }
  return <section className="handoff" aria-label="Review handoff"><div>
    <strong>{role === 'marketing' ? 'Compliance handoff' : 'Marketing view'}</strong>
    <p>{role === 'marketing' ? 'Open this submission in the Compliance workspace.' : 'Open the same submission in the Marketing workspace.'}</p></div>
    <div className="form-actions"><a data-guide="handoff" className="button secondary" href={href}>Open in {label}<Icon name="arrow" /></a>
      <Button variant="bare" glyph="copy" onClick={copy}>Copy review link</Button></div></section>;
}
