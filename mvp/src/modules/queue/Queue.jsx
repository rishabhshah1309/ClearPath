import { useState } from 'react';
import { Badge, Button, Icon, Intro, Panel, Refresh, Status } from '../../ui.jsx';
import { activeHold, caseStage, caseStages, day, highRisk, isReviewWork, latest, openFindings,
  openFollowup, pacificDay, reviewTarget, statusInfo } from '../../shared.js';

function duration(ms) {
  if (ms == null) return '—';
  if (ms < 60_000) return '<1 min';
  if (ms < 3_600_000) return Math.round(ms / 60_000) + ' min';
  if (ms < 86_400_000) return (ms / 3_600_000).toFixed(1) + ' hr';
  return (ms / 86_400_000).toFixed(1) + ' days';
}
function mean(times) {
  return times.length ? times.reduce((total, time) => total + time, 0) / times.length : null;
}
function Turnaround({ items }) {
  const approved = items.filter(item => item.decision);
  const elapsed = approved.map(item => Date.parse(item.decision.at) - Date.parse(item.versions[0].at)).sort((a, b) => a - b);
  const median = elapsed.length ? (elapsed[Math.floor(elapsed.length / 2)] + elapsed[Math.floor((elapsed.length - 1) / 2)]) / 2 : null;
  const revisions = items.flatMap(item => item.changes.flatMap(change => {
    const reply = item.versions.find(version => version.number === change.version + 1);
    return reply ? [Date.parse(reply.at) - Date.parse(change.at)] : [];
  }));
  const reviewer = approved.map(item => {
    let start;
    let total = 0;
    for (const event of item.activity) {
      if (['Submitted for review', 'Revision submitted'].includes(event.type)) start = Date.parse(event.at);
      if (start && ['Changes requested', 'Approved'].includes(event.type)) {
        total += Date.parse(event.at) - start;
        start = null;
      }
    }
    return total;
  });
  const metrics = [['Median time to approval', duration(median)], ['Avg. time with compliance', duration(mean(reviewer))],
    ['Avg. wait for a submitted revision', duration(mean(revisions))], ['Open affiliate follow-ups', items.filter(openFollowup).length]];
  return <div className="spaced"><Panel title="Workspace turnaround"><div className="throughput">{metrics.map(([label, value]) =>
    <div key={label}><strong>{value}</strong><span>{label}</span></div>)}</div></Panel></div>;
}
export default function Queue({ workspace, go }) {
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const { role, submissions: items } = workspace;
  const marketing = role === 'marketing';
  const stage = { in_review: 0, resubmitted: 0, submitted: 0, changes_requested: 1, approved: 2 };
  const guided = items.find(item => item.id === workspace.demoId);
  const today = pacificDay();
  const query = search.trim().toLowerCase();
  const available = items.filter(item => (filter === 'all' || item.status === filter) &&
    [item.title, item.reference, item.partner, ...item.versions.map(version => version.proof?.name)]
      .some(value => value?.toLowerCase().includes(query)))
    .sort((a, b) => stage[a.status] - stage[b.status] || reviewTarget(a).localeCompare(reviewTarget(b)) ||
      Number(highRisk(openFindings(latest(b)))) - Number(highRisk(openFindings(latest(a)))));
  const metrics = [['Ready for review', items.filter(item => ['submitted', 'resubmitted'].includes(item.status)).length, 'queue'],
    ['In review', items.filter(item => item.status === 'in_review').length, 'clock'],
    ['Waiting on marketing', items.filter(item => item.status === 'changes_requested').length, 'chat'],
    ['Review target overdue', items.filter(item => isReviewWork(item) && reviewTarget(item) < today).length, 'flag']];
  return <><Intro title={marketing ? 'My submissions' : 'Review queue'}
    detail={marketing ? 'Submit creative and track what needs your attention.' : 'Track incoming creative, revisions, and decisions.'}>
    <Refresh />{marketing && <Button glyph="plus" onClick={() => go('intake')}>New submission</Button>}</Intro>
    {guided && <aside className="demo-callout guided-callout"><span className="callout-icon"><Icon name="file" /></span>
      <div><strong>Guided demo · {guided.title}</strong><p>{marketing ? 'See what compliance requested, then submit a revision.'
        : 'Review the flagged payment claim, request changes, then verify the approved placement.'}</p></div>
      <Button glyph="arrow" variant="secondary" onClick={() => go('detail', guided.id)}>Open guided case</Button></aside>}
    <section className="stats" aria-label="Queue totals">{metrics.map(([label, value, glyph]) =>
      <article className="stat" key={label}><span className="stat-icon"><Icon name={glyph} /></span><div><strong>{value}</strong><span>{label}</span></div></article>)}</section>
    <section className="panel"><div className="panel-head queue-head"><h2>Submissions</h2><div className="queue-tools">
      {workspace.mode === 'live' && <label className="filter">Search<input type="search" value={search} onChange={event => setSearch(event.target.value)}
        placeholder="Title, reference, or file" /></label>}<label className="filter">Status
      <select value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All statuses</option>
        {Object.entries(statusInfo).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}</select></label></div></div>
      {available.length ? <div className="table-wrap" tabIndex={0} role="region" aria-label="Submission table"><table><thead><tr>{['Creative', 'Status', 'Next owner', 'Findings', 'Review target', 'Launch']
        .map(label => <th key={label} scope="col">{label}</th>)}</tr></thead><tbody>{available.map(item => {
        const version = latest(item);
        const followup = openFollowup(item);
        const unresolved = item.status === 'approved' ? [] : openFindings(version);
        const target = reviewTarget(item);
        const risk = highRisk(unresolved);
        return <tr key={item.id}><td><button type="button" className="record-link" onClick={() => go('detail', item.id)}>{item.title}<Icon name="arrow" /></button>
          <small>{item.reference} · {item.product} · {item.partner || item.channel} · v{version.number}</small></td>
          <td><Status item={item} />{activeHold(followup) && <small className="overdue">Placement on hold</small>}</td>
          <td>{followup ? caseStages[caseStage(followup)][1] : statusInfo[item.status][2]}</td>
          <td>{unresolved.length ? <Badge color={risk ? 'amber' : 'blue'}>{unresolved.length} open{risk && ' · high priority'}</Badge> : '—'}</td>
          <td>{isReviewWork(item) ? <span className={target < today ? 'overdue' : ''}>{day(target)}{target < today ? ' · Overdue' : target === today ? ' · Today' : ''}</span> : '—'}</td>
          <td>{day(item.launch)}</td></tr>;
      })}</tbody></table></div> : <div className="empty"><span className="callout-icon"><Icon name="queue" /></span>
        <strong>{items.length ? 'No matching submissions' : 'No submissions yet'}</strong>
        <p>{marketing ? 'New creative and compliance feedback will appear here.' : 'Creative appears here after marketing submits it.'}</p></div>}
    </section>{!marketing && <Turnaround items={items} />}</>;
}
