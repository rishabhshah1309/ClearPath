import Bulk from '../bulk/Bulk.jsx';
import { useEffect, useState } from 'react';
import { Badge, Button, Icon, Intro, Panel, Pages, Refresh, Status } from '../../ui.jsx';
import { activeHold, caseStage, caseStages, day, highRisk, isReviewWork, latest, openFindings,
  openFollowup, pacificDay, reviewTarget, statusInfo } from '../../shared.js';

function duration(ms) {
  if (ms == null) return '—';
  if (ms < 60_000) return '<1 min';
  if (ms < 3_600_000) return Math.round(ms / 60_000) + ' min';
  if (ms < 86_400_000) return (ms / 3_600_000).toFixed(1) + ' hr';
  return (ms / 86_400_000).toFixed(1) + ' days';
}
function Turnaround({ values }) {
  const metrics = [['Median time to approval', duration(values[0])], ['Avg. time with compliance', duration(values[1])],
    ['Avg. wait for a submitted revision', duration(values[2])], ['Open affiliate follow-ups', values[3]]];
  return <div className="spaced"><Panel title="Workspace turnaround"><div className="throughput">{metrics.map(([label, value]) =>
    <div key={label}><strong>{value}</strong><span>{label}</span></div>)}</div></Panel></div>;
}
export default function Queue({ workspace, go, filters, setFilters }) {
  const [search, setSearch] = useState(filters.q || '');
  useEffect(() => {
    if (search === (filters.q || '')) return;
    const timer = setTimeout(() => setFilters(current => ({ ...current, q: search, page: 1 })), 280);
    return () => clearTimeout(timer);
  }, [search, filters.q]);
  const { role, submissions: available, totals, members } = workspace;
  const marketing = role === 'marketing';
  const bulk = workspace.me.permissions.includes('assign');
  const selectable = available.filter(r=>isReviewWork(r)||r.status==='changes_requested');
  const [checks,setChecks]=useState([]);
  const selected = selectable.filter(r=>checks.some(c=>c.id===r.id && c.revision===r.revision));
  const all = selectable.length>0 && selected.length===selectable.length;
  useEffect(()=>setChecks([]),[filters,workspace.page]);
  const guided = available.find(item => item.id === workspace.demoId);
  const today = workspace.today || pacificDay();
  const lanes = ['ready','in_review','changes_requested','overdue'];
  function changeLane(lane) {
    setSearch('');
    setFilters({page:1, lane: filters.lane === lane ? '' : lane});
  }
  const filtered=filters.lane || filters.q || (filters.owner && filters.owner!=='all') || (filters.status && filters.status!=='all');
  const next = !marketing && workspace.nextReview;
  const nextLabel = next && available.find(r=>r.id===next.id)?.status==='in_review' ? 'Resume review' : 'Next review';
  const metrics = [['Ready for review', totals[0], 'queue'], ['In review', totals[1], 'clock'],
    ['Waiting on marketing', totals[2], 'chat'], ['Review target overdue', totals[3], 'flag']];
  return <><Intro title={marketing ? 'My submissions' : 'Review queue'}
    detail={marketing ? 'Submit creative and track what needs your attention.' : 'Track incoming creative, revisions, and decisions.'}>
    <Refresh />{next && !filtered && <Button glyph="arrow" onClick={()=>go('detail',next.id)}>{nextLabel} · {next.reference}</Button>}{workspace.me.permissions.includes('import') && <Button variant="secondary" glyph="file" onClick={() => go('imports')}>Import reviews</Button>}{marketing && <Button glyph="plus" onClick={() => go('intake')}>New submission</Button>}</Intro>
    {guided && !filtered && ['submitted','changes_requested','resubmitted','in_review'].includes(guided.status) && <aside className="demo-callout guided-callout"><span className="callout-icon"><Icon name="file" /></span>
      <div><strong>Guided demo · {guided.title}</strong><p>{marketing ? (guided.status==='changes_requested' ? 'Review the feedback, then submit a revision.' : 'Inspect the submitted creative or open it in Compliance.')
        : 'Review the flagged payment claim, request changes, then verify the approved placement.'}</p></div>
      <Button data-guide="case" glyph="arrow" variant="secondary" onClick={() => go('detail', guided.id)}>Open guided case</Button></aside>}
    <section className="stats lanes" aria-label="Queue totals">{metrics.map(([label, value, glyph],i) =>
      <button type="button" aria-pressed={filters.lane===lanes[i]} className="stat" key={label} onClick={()=>changeLane(lanes[i])}><span className="stat-icon"><Icon name={glyph} /></span><span><strong>{value}</strong><span>{label}</span></span></button>)}</section>
    <section className="panel queue-panel"><div className="panel-head queue-head"><h2>{filters.lane ? metrics[lanes.indexOf(filters.lane)][0] : 'Submissions'} · {workspace.count}</h2>
      {!!filtered && <Button variant="bare" glyph="close" onClick={()=>{setSearch('');setFilters({page:1});}}>Clear filters</Button>}<div className="queue-tools">
      <label className="filter">Search<input type="search" value={search} onChange={event => setSearch(event.target.value)}
        placeholder="Title, ID, or file" /></label>
      <label className="filter">Reviewer<select value={filters.owner || 'all'} onChange={e => setFilters({ ...filters, page: 1, owner: e.target.value })}>
        <option value="all">All reviewers</option><option value="unassigned">Unassigned</option>
        {members.filter(m => m.active && m.role === 'compliance').map(m => <option key={m.id} value={m.id}>{m.id === workspace.me.id ? 'Assigned to me' : m.name}</option>)}
      </select></label><label className="filter">Status
      <select value={filters.status || 'all'} onChange={e => setFilters({ ...filters, page: 1, lane:'', status: e.target.value })}><option value="all">All statuses</option>
        {Object.entries(statusInfo).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}</select></label></div></div>
      {bulk && selected.length>0 && <Bulk key={selected.map(r=>r.id).join()} rows={selected} clear={()=>setChecks([])} />}
      {available.length ? <div className="table-wrap" tabIndex={0} role="region" aria-label="Submission table"><table><thead><tr>{bulk && <th className="op-check"><input type="checkbox" aria-label="Select active reviews on this page" checked={all} disabled={!selectable.length} onChange={()=>setChecks(all?[]:selectable)} /></th>}{['Creative', 'Status', 'Next owner', 'Findings', 'Review target', 'Launch']
        .map(label => <th key={label} scope="col">{label}</th>)}</tr></thead><tbody>{available.map(item => {
        const version = latest(item);
        const followup = openFollowup(item);
        const unresolved = selectable.includes(item) ? openFindings(version) : [];
        const target = reviewTarget(item);
        const risk = highRisk(unresolved);
        const ai = version.aiPreflight;
        const aiCount = selectable.includes(item) && (ai?.count ?? ai?.findings?.length);
        return <tr key={item.id}>{bulk && <td className="op-check">{selectable.includes(item) && <input type="checkbox" aria-label={'Select '+item.title} checked={selected.includes(item)} onChange={()=>setChecks(selected.includes(item)?selected.filter(r=>r!==item):[...selected,item])}/>}</td>}<td className="queue-title">{item.priority==='urgent' && selectable.includes(item) && <Badge color="rose">Urgent</Badge>} <button type="button" className="record-link" onClick={() => go('detail', item.id)}>{item.title}<Icon name="arrow" /></button>
          <small>{item.reference} · {item.product} · {item.partner || item.channel} · v{version.number}</small>
          {item.legacyId && <small>Imported · {item.legacyId}</small>}</td>
          <td data-label="Status"><Status item={item} />{activeHold(followup) && <small className="overdue">Placement on hold</small>}</td>
          <td data-label="Next owner">{followup ? caseStages[caseStage(followup)][1] : statusInfo[item.status][2]}<small>{members.find(m => m.id === item.reviewer)?.name || 'Unassigned'}</small></td>
          <td data-label="Findings">{unresolved.length ? <Badge color={risk ? 'amber' : 'blue'}>{unresolved.length} open{risk && ' · high priority'}</Badge> : aiCount ? null : '—'}
            {selectable.includes(item) && (aiCount > 0 ? <small>{aiCount} AI suggestion{aiCount > 1 ? 's' : ''}</small>
              : ai?.state === 'unavailable' ? <small>AI incomplete</small> : null)}</td>
          <td data-label="Review target">{isReviewWork(item) ? <span className={target < today ? 'overdue' : ''}>{day(target)}{target < today ? ' · Overdue' : target === today ? ' · Today' : ''}</span> : '—'}</td>
          <td data-label="Launch">{day(item.launch)}</td></tr>;
      })}</tbody></table></div> : <div className="empty"><span className="callout-icon"><Icon name="queue" /></span>
        <strong>{workspace.total ? 'No matching submissions' : 'No submissions yet'}</strong>
        <p>{filtered ? 'Clear filters to see the full queue.' : marketing ? 'New creative and compliance feedback will appear here.' : 'Creative appears here after marketing submits it.'}</p></div>}
    <Pages {...{ workspace, filters, setFilters }} /></section>{!marketing && <Turnaround values={workspace.metrics} />}</>;
}
