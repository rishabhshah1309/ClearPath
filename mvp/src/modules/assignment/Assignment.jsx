import { useState } from 'react';
import { Button, useWorkspaceUi } from '../../ui.jsx';

export function Assignment({ item }) {
  const { workspace, mutate, flash } = useWorkspaceUi();
  const { members, me } = workspace;
  const [target, setTarget] = useState(item.reviewer || '');
  const reviewer = members.find(m => m.id === item.reviewer);
  const eligible = members.filter(m => m.active && m.role === 'compliance' && m.products.includes(item.product) && !item.authors.includes(m.id));
  const manage = me.permissions.includes('assign');
  const claim = !reviewer && eligible.some(m => m.id === me.id);
  const closed = item.status === 'approved' && item.channel !== 'Affiliate';
  async function change(reviewer) {
    try { await mutate('assign', item, { reviewer }); } catch (failure) { flash(failure.message); }
  }
  return <section className="assignment"><div><strong>Reviewer · {reviewer?.name || 'Unassigned'}</strong>
    <small>{reviewer ? reviewer.load + ' open reviews' : 'Needs an eligible Compliance reviewer'}</small></div>
    {!closed && (manage ? <div className="form-actions"><select aria-label="Assign reviewer" value={target} onChange={e => setTarget(e.target.value)}>
      <option value="">Unassigned</option>{eligible.map(m => <option key={m.id} value={m.id}>{m.name} · {m.load} open{!m.available && ' · manual'}</option>)}
    </select>{target !== (item.reviewer || '') && <Button onClick={() => change(target || null)}>Save assignment</Button>}</div>
      : claim && <Button variant="secondary" onClick={() => change(me.id)}>Assign to me</Button>)}
  </section>;
}
