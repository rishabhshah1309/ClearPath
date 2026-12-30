import {useState} from 'react';
import { Intro, Panel, Refresh, Button } from '../../ui.jsx';
import { day } from '../../shared.js';

const rules = { payment:'Advertised payment', affiliate:'Affiliate disclosure', mortgage:'Mortgage representation', card:'Card terms' };
function bars(entries, empty) {
  const high = Math.max(1, ...entries.map(([,v])=>v));
  return entries.length ? entries.map(([label,n])=><div key={label} className="op-bar">
    <span>{label}</span><div><i style={{width:100*n/high+'%'}} /></div><strong>{n}</strong>
  </div>) : <p>{empty}</p>;
}
function value(n, unit) {
  if(n == null) return '—';
  if(unit==='h' && n<1) return n < 1/60 ? '<1 min' : Math.round(n*60)+' min';
  return +n.toFixed(1) + unit;
}
export default function Analytics({workspace:w,filters,setFilters,go}) {
  const [trend,setTrend]=useState('completed');
  const duration=trend==='median';
  const data=w.analytics, days=Number(filters.days || 30);
  const reviewers=w.members.filter(m=>m.active && m.role==='compliance');
  const keys=[['completed','Reviews completed',''],['median','Median approval time','h'],['first','First-pass approvals','%'],['revisions','Revisions per decision','']];
  return <><Intro title="Review analytics" detail="Across your products · Pacific time">
    <select aria-label="Reporting period" value={days} onChange={e=>setFilters({days:e.target.value,page:1})}>
      {[7,30,90].map(n=><option key={n} value={n}>Last {n} days</option>)}</select><Refresh />
  </Intro>
  {!data || data.days!==days ? <p role="status">Loading metrics…</p> : <>
    {w.mode==='demo' && <p className="op-caption">Practice workspace · Calculated from demo activity</p>}
    <section className="stats op-cards">{keys.map(([key,label,unit])=><article key={key}>
      <span>{label}</span><strong>{value(data.current[key],unit)}</strong>
      <small>Previous {days} days · {value(data.previous[key],unit)}</small></article>)}</section>
    <div className="op-grid">
      <Panel title="Decisions over time">
        <select aria-label="Trend metric" value={trend} onChange={e=>setTrend(e.target.value)}>
          <option value="completed">Reviews completed</option><option value="median">Median approval time</option></select>
        <div className="op-trend">{data.buckets.map(b=><div key={b.day}>
          <b>{value(b[trend],duration?'h':'')}</b><div><i style={{height:100*(b[trend]||0)/Math.max(0.001,...data.buckets.map(p=>p[trend]||0))+'%'}} /></div>
          <small>{day(b.day)}</small></div>)}</div>
        <p className="op-caption">{days/data.buckets.length}-day intervals · {data.current.approved} approved · {data.current.completed-data.current.approved} rejected</p>
      </Panel>
      <Panel title="Where work is waiting">
        {bars([['Ready for review',w.totals[0]],['In review',w.totals[1]],['With Marketing',w.totals[2]],['Placement cases',w.metrics[3]]])}
        <div className="op-inline"><span>{w.totals[3]} past target</span><Button variant="secondary" onClick={()=>go('queue')}>Open queue</Button></div>
      </Panel>
      <Panel title="Open workload by reviewer">{bars(reviewers.map(m=>[m.name,m.load]),'No eligible reviewers.')}
        <small>Includes assigned revisions and open placement cases.</small></Panel>
      <Panel title="Rule matches by category">{bars(Object.entries(data.rules).map(([k,v])=>[data.ruleNames?.[k]||rules[k]||k,v]),'No recorded rule matches.')}<small>All submitted versions</small></Panel>
      <Panel title="AI dispositions">{bars(Object.entries(data.ai).map(([k,v])=>[k==='requested'?'Revision requested':k[0].toUpperCase()+k.slice(1),v]),'No AI findings addressed yet.')}<small>Latest disposition per finding on each version</small></Panel>
      <Panel title="Submissions by channel">{bars(Object.entries(data.channels),'No submissions yet.')}<small>All submissions in your product scope</small></Panel>
    </div>
    <details className="op-notes"><summary>How metrics are calculated</summary>
      <p>Period totals count approval and rejection events, including new decisions after reopening. Approval time runs from the first submission. First-pass rate measures approvals on version one. Revisions count additional versions at each decision. Empty samples show a dash.</p>
      <p>Workload and waiting stages reflect the current queue. Categories, channels and dispositions cover all recorded history.</p>
    </details>
    {!!data.legacy && <p>{data.legacy} older records lack detailed metrics until their next update.</p>}
  </>}</>;
}
