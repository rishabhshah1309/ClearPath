import {useState} from 'react';
import { Intro, Button, Badge, Refresh, useWorkspaceUi } from '../../ui.jsx';
import { timestamp,day } from '../../shared.js';

export default function Notifications({workspace,go}) {
  const {mutate,flash}=useWorkspaceUi();
  const [filter,setFilter]=useState('All');
  const rows=workspace.notifications.filter(n=>filter==='All'||(filter==='Unread'?!n.read:['Escalation','Expiration'].includes(n.kind)));
  const unread=rows.filter(n=>!n.read);
  async function acknowledge(items){
    try{await mutate('acknowledge',null,{ids:items.map(n=>n.id)});}
    catch(error){flash(error.message);}
  }
  return <><Intro title="Notifications" detail={workspace.unread+' unread · Updates for your products and role'}>
    <Refresh />{!!unread.length && <Button onClick={()=>acknowledge(unread)}>Mark visible as read</Button>}
  </Intro>
  <section className="panel"><div className="panel-head"><div className="op-inline">
    {['All','Unread','Escalations'].map(label=><Button key={label} aria-pressed={filter===label} variant={filter===label?'primary':'bare'} onClick={()=>setFilter(label)}>{label}</Button>)}</div></div>
    {rows.map(n=><article className={'op-event'+(n.read?'':' unread')} key={n.id}>
      <div><Badge color={['Escalation','Expiration'].includes(n.kind)?'rose':'teal'}>{n.kind}</Badge>
      <small> {n.at.length===10?day(n.at):timestamp(n.at)}</small>
      <p><button className="record-link" onClick={()=>go('detail',n.record)}>{n.reference} · {n.title}</button></p><span>{n.label}</span></div>
      {!n.read && <Button variant="secondary" onClick={()=>acknowledge([n])}>Mark read</Button>}
    </article>)}
    {!rows.length && <p className="panel-body">You’re caught up here.</p>}
  </section><p className="op-caption">Up to 100 updates, unread first. Past-due reviews escalate to the assigned reviewer and leads at the start of the next Pacific calendar day.</p></>;
}
