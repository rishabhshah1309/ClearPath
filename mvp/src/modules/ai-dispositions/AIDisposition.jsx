import {useState} from 'react';
import {Badge,Button,Field,CommandForm} from '../../ui.jsx';
import {timestamp} from '../../shared.js';

export default function AIDisposition({item,issue,actionable}) {
  const [editing,setEditing]=useState(false);
  const entry=item.versions.at(-1).aiDispositions?.[issue.id];
  return <div className="op-disposition">
    {entry && <><Badge color={['dismissed','verified'].includes(entry.outcome)?'teal':'amber'}>
      {{accepted:'Accepted · fix needed',dismissed:'Dismissed',verified:'Verified with evidence',requested:'Revision requested'}[entry.outcome]}</Badge>
      <p>{entry.note}</p><small>{entry.actor} · {timestamp(entry.at)}</small></>}
    {actionable && <><Button variant="secondary" data-guide="ai-disposition" onClick={()=>setEditing(!editing)}>
      {editing?'Cancel':entry?'Change disposition':'Review finding'}</Button>
      {editing && <CommandForm item={item} action="ai_disposition" label="Save AI disposition" glyph="check">
        <input type="hidden" name="issueId" value={issue.id}/>
        <label>AI disposition<select name="outcome" required defaultValue="">
          <option value="" disabled>Choose outcome</option><option value="accepted">Accept · fix needed</option>
          <option value="verified">Verified with evidence</option><option value="dismissed">Dismiss · not applicable</option>
          {entry && <option value="reopen">Reopen finding</option>}
        </select></label>
        <Field name="note" label="Reason or evidence" required rows={3} limit={900}/>
        <small>Accepted findings keep approval paused. Request a revision or verify the supporting evidence.</small>
      </CommandForm>}</>}
  </div>;
}
