import {useState} from 'react';
import {Button,CommandForm,Field,Panel,useWorkspaceUi} from '../../ui.jsx';
import {openFollowup,timestamp,statusInfo} from '../../shared.js';

export function Lifecycle({item,reviewing,mine}) {
  const [editing,setEditing]=useState(false);
  const {workspace:{me}}=useWorkspaceUi();
  const closed=item.closure || item.decision;
  const approver=mine && me.permissions.includes('approve');
  const withdraw=!closed && me.role==='marketing' && item.authors.includes(me.id);
  const action=withdraw?'withdraw':!approver?null:reviewing?'reject':closed&&!openFollowup(item)?'reopen':null;
  if(!action) return null;
  const [label,help]={
    reject:['Reject submission','End this review. For correctable issues, use Request changes.'],
    withdraw:['Withdraw submission','Remove this submission from active review and notify Compliance.'],
    reopen:['Reopen review','Return this version to review. Previous decisions will be archived and findings must be reviewed again. Any prior approval will no longer apply.'],
  }[action];
  return <section className="op-life">
    <Button variant="secondary" onClick={()=>setEditing(!editing)}>{editing?'Cancel':label}</Button>
    {editing && <CommandForm item={item} action={action} label={'Confirm · '+label}>
      <p>{help}</p><Field name="note" label="Reason for decision" autoFocus required rows={3}/>
    </CommandForm>}
  </section>;
}

export function DecisionHistory({item}){
  if(!item.pastDecisions?.length) return null;
  return <Panel title="Previous decisions">{item.pastDecisions.slice().reverse().map((decision,i)=>
    <div key={i}><strong>{statusInfo[decision.status][0]} · v{decision.version}</strong>
    <p>{decision.rationale}</p>{decision.placement && <p>{decision.placement.observations.length} prior placement checks archived with this decision.</p>}<small>{decision.actor} · {timestamp(decision.at)}</small></div>)}</Panel>;
}
