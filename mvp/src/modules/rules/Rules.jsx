import { useState } from 'react';
import { Badge, Button, Intro, Panel, Refresh, useWorkspaceUi } from '../../ui.jsx';
import { timestamp } from '../../shared.js';
import Editor from './Editor.jsx';

export const conditions = {
  contains:'Contains any phrase', missing:'Missing all listed phrases',
  payment:'Monthly payment amount', card:'Card APR or annual fee',
  mortgage:'Mortgage guarantee or endorsement', affiliate:'Missing affiliate disclosure',
};
export const scope = rule => [rule.products.join(', '),rule.channel || 'All channels',rule.partner].filter(Boolean).join(' · ');
export function Details({rule}) {
  if (!rule) return <p>No earlier rule.</p>;
  return <div className="rule-details">
    <strong>{rule.title}</strong>
    <p>{scope(rule)}</p>
    <p>{rule.enabled ? 'Enabled' : 'Disabled'} · {rule.severity} · {conditions[rule.condition]}</p>
    {!!rule.phrases.length && <blockquote>{rule.phrases.join(' / ')}</blockquote>}
    <p>{rule.guidance}</p>
    {rule.source ? <a className="source" target="_blank" rel="noopener noreferrer" href={rule.source}>{rule.label} ↗</a> : <small>{rule.label}</small>}
  </div>;
}

function History({library,open}) {
  return <Panel title="Publication history">
    {!library.history.length && <p>Publish a change to record the author, date, test result and reason here.</p>}
    {library.history.map(event=>{
      const entry=library.entries.find(e=>e.id===event.rule.id);
      return <details className="rule-history" key={event.version}>
        <summary><strong>{event.rule.title}</strong> · {event.version}
          <small>{event.rule.enabled?'Published':'Disabled'} by {event.actor} · {timestamp(event.at)}</small></summary>
        <p>{event.reason}</p>
        <small>Tested by {event.test.actor} · {timestamp(event.test.at)} · {event.test.source} · {event.test.matched?'Flagged':'No flag'}</small>
        <div className="compare-grid"><div><h3>Previous</h3><Details rule={event.previous}/></div>
          <div><h3>Published</h3><Details rule={event.rule}/></div></div>
        {entry && !entry.draft && event.previous && <Button variant="secondary" onClick={()=>open(entry,event.previous)}>Restore previous as draft</Button>}
      </details>;
    })}
  </Panel>;
}

export default function Rules({workspace}) {
  const {refresh,flash}=useWorkspaceUi();
  const [edit,setEdit]=useState(null);
  const [tab,setTab]=useState('All rules');
  const [search,setSearch]=useState('');
  const library=workspace.ruleLibrary;
  if(!library) return <div className="form-actions"><p role="status">Loading rule management…</p><Refresh/></div>;
  function open(entry={},restore) {
    const base=restore || entry.draft?.rule || entry.current;
    setEdit({entry,restore,base,revision:library.revision});
    window.scrollTo(0,0);
  }
  function close(message){
    setEdit(null);setTab('All rules');setSearch('');
    window.scrollTo(0,0);
    if(message) flash(message);
    else refresh();
  }
  if(edit) return <Editor {...{edit,library,close,workspace}}/>;
  const entries=library.entries;
  const groups={'All rules':entries,'Drafts':entries.filter(e=>e.draft),'Disabled':entries.filter(e=>e.current && !e.current.enabled)};
  const visible=groups[tab]?.filter(e=>[e.current,e.draft?.rule].some(r=>r &&
    [r.title,scope(r),conditions[r.condition],...r.phrases].join(' ').toLowerCase().includes(search.trim().toLowerCase())));
  return <section className="rules">
    <Intro title="Rule management" kicker={'PREFLIGHT  /  '+library.version}
      detail="Control which claims and missing disclosures get flagged in creative copy.">
      <Refresh/><Button data-guide="create-rule" glyph="plus" onClick={()=>open()}>Create rule</Button>
    </Intro>
    <div className="rule-tools">
      <div className="rule-tabs">{[...Object.keys(groups),'History'].map(name=>
        <button key={name} type="button" aria-label={name} aria-pressed={tab===name} onClick={()=>setTab(name)}>{name}
          {groups[name] && <span>{groups[name].length}</span>}</button>)}</div>
      {visible && <input type="search" value={search} aria-label="Search rules" placeholder="Search rules or phrases" onChange={e=>setSearch(e.target.value)}/>}
    </div>
    {visible ? <section className="panel rule-library">
      {!visible.length && <p className="empty">{search?'No rules match your search.':'No rules in this view.'}</p>}
      {visible.map(entry=>{
        const {current,draft,id}=entry;
        const r=current || draft.rule;
        return <article className="rule-line" key={id}>
          <div><div className="rule-title"><strong>{r.title}</strong>
            {current && <Badge color={current.enabled?'teal':'rose'}>{current.enabled?'Active':'Disabled'}</Badge>}
            {draft && <Badge color="amber">{draft.test?.inScope?'Tested draft':'Draft'}</Badge>}</div>
            <p>{scope(r)}</p><small>{conditions[r.condition]} · {r.severity==='High'?'High priority':'Standard review'}</small>
            {draft && <small>Draft · {draft.rule.title} · {draft.actor} · {timestamp(draft.at)}</small>}</div>
          <Button variant="secondary" glyph="arrow" aria-label={(draft?'Resume draft for ':'Edit ')+r.title}
            onClick={()=>open(entry)}>{draft?'Resume draft':'Edit rule'}</Button>
        </article>;
      })}
    </section> : <History {...{library,open}}/>}
    <p className="rule-hint">Published changes apply to new submissions, imports and revisions in this workspace. Existing review records keep their original policy. AI suggestions are separate.</p>
  </section>;
}
