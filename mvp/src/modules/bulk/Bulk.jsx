import {useState} from 'react';
import {Button,useWorkspaceUi} from '../../ui.jsx';
export default function Bulk({rows,clear}){
  const [task,setTask]=useState('priority'), [reviewer,setReviewer]=useState(''), [priority,setPriority]=useState('urgent');
  const [error,setError]=useState('');
  const {workspace,mutate}=useWorkspaceUi();
  const eligible=workspace.members.filter(m=>m.active && m.role==='compliance' && rows.every(r=>m.products.includes(r.product)&&!r.authors.includes(m.id)));
  async function apply(){
    setError('');
    try{
      await mutate('bulk',null,{operation:task,priority,reviewer,items:rows.map(({id,revision})=>({id,revision}))});
      clear();
    }catch(e){setError(e.message);}
  }
  return <div className="op-bulk"><div className="op-inline">
    <strong>{rows.length} selected</strong>
    <select aria-label="Bulk action" value={task} onChange={e=>{setTask(e.target.value);setError('');}}>
      <option value="priority">Set priority</option><option value="assign">Assign reviewer</option><option value="remind">Remind next owners</option>
    </select>
    {task==='priority' && <select aria-label="Priority" value={priority} onChange={e=>setPriority(e.target.value)}><option value="urgent">Urgent</option><option value="normal">Normal</option></select>}
    {task==='assign' && <select aria-label="Bulk reviewer" value={reviewer} onChange={e=>setReviewer(e.target.value)}>
      <option value="">Choose eligible reviewer</option>{eligible.map(m=><option key={m.id} value={m.id}>{m.name} · {m.load} open{m.available?'':' · manual'}</option>)}</select>}
    <Button onClick={apply}>{task==='remind'?'Send in-app reminders':'Apply to '+rows.length}</Button>
    <Button variant="bare" onClick={clear}>Clear</Button>
  </div>{error && <p role="alert" className="form-error">{error}</p>}</div>;
}
