import { useState } from 'react';
import { accessUrl, credential, savedAccess } from './access.js';
import { roleNames } from './shared.js';
import { Button, Field, Icon, Panel } from './ui.jsx';

const roles = Object.entries(roleNames);
const stages = [
  ['file','Submit a campaign','Attach the artwork, offer terms and exact copy.'],
  ['shield','Resolve findings','Compare revisions and record a decision.'],
  ['link','Check the live placement','Track affiliate corrections through release.'],
];

export function Portal({ start, error }) {
  const ruleDemo = new URLSearchParams(location.search).get('demo') === 'rules';
  return <div className="landing portal">
    <section className="hero">
      <div className="hero-copy">
        <div className="eyebrow">ClearPath Financial · Marketing operations</div>
        <h1>{ruleDemo?'Rule management':'Marketing compliance review'}</h1>
        <p>{ruleDemo?'Edit a check or create a new one, compare results on sample creative and publish in your own demo workspace.':'See which campaigns need attention, review changes against the original evidence and keep a record of every decision.'}</p>
        <div className="hero-actions">
          <Button onClick={()=>start(ruleDemo?'rules':'queue')} glyph={ruleDemo?'rules':'queue'}>{ruleDemo?'Try rule management':'Explore review queue'}</Button>
          <Button data-guide="tour" variant="secondary" glyph="guide" onClick={()=>start('tour')}>Start walkthrough</Button>
        </div>
        <small>Both demos use fictional campaigns. No sign-in required.</small>
        {error && <p className="landing-error" role="alert">{error}</p>}
      </div>
      <div className="portal-flow"><h2>From draft to release</h2>
        <ol className="how">{stages.map(([glyph,title,detail])=><li key={title}>
          <Icon name={glyph}/><div><strong>{title}</strong><small>{detail}</small></div>
        </li>)}</ol>
      </div>
    </section>
    <div className="role-grid">
      <article className="panel role-card"><span className="callout-icon"><Icon name="guide"/></span>
        <h2>Practice workspace</h2><p>Try a blank demo, open separate role links or return to a demo in this tab.</p>
        <a className="button secondary" href="/demo">Demo options<Icon name="arrow"/></a></article>
      <article className="panel role-card"><span className="callout-icon"><Icon name="shield"/></span>
        <h2>Live workspace</h2><p>Set up or return to a persistent team workspace with private access links.</p>
        <a className="button secondary" href="/live">Open live workspace<Icon name="arrow"/></a></article>
    </div>
  </div>;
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
          <small>Use fictional or redacted material for this prototype. Anyone with a private link can act as its owner. Save and share each link separately.</small>
          <Button type="submit" glyph="plus">Create live workspace</Button></form>
      </Panel>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {!links && <Panel title="Already have workspace access?"><div className="form-actions">{roles.map(([role, label]) =>
      <a className="button secondary" key={role} href={accessUrl(mode, role)}>{savedAccess(mode, role) ? 'Resume ' : 'Open '}{label}</a>)}</div></Panel>}
  </div>;
}

export function RoleAccess({ mode, role, workspaceId, recordId, view, error }) {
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
    history.replaceState(null, '', accessUrl(mode, role, { workspaceId: scope.workspaceId, recordId, view, token }));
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

export function Handoff({ mode, role, workspaceId, recordId, flash, placement = false }) {
  const target = role === 'marketing' ? 'compliance' : 'marketing';
  const label = roleNames[target];
  const href = accessUrl(mode, target, { workspaceId, recordId, view: placement ? 'placement' : '' });
  async function copy() {
    try { await navigator.clipboard.writeText(new URL(href, location.origin).href); flash('Review link copied.'); }
    catch { flash('Open the review and copy its address.'); }
  }
  return <section className="handoff" aria-label="Review handoff"><div>
    <strong>{role === 'marketing' ? 'Compliance handoff' : 'Marketing view'}</strong>
    <p>{placement ? 'Continue this placement case as ' + label + '.' : mode==='demo' ? 'Switch roles on this record in the same tab.' : 'Share the review link. Your teammate needs separate access.'}</p></div>
    <div className="form-actions"><a data-guide="handoff" className="button secondary" href={href}>Open in {label}<Icon name="arrow" /></a>
      <Button variant="bare" glyph="copy" onClick={copy}>Copy review link</Button></div></section>;
}
