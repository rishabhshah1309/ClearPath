import {timestamp,statusInfo,caseStage,caseStages} from '../../shared.js';

export default function Audit({item}) {
  const decisions=[...(item.pastDecisions||[]),item.decision||item.closure].filter(Boolean);
  return <article className="print-audit">
    <header>ClearPath Financial · Marketing compliance · {item.reference}</header>
    <h1>{item.title}</h1>
    <p>{item.product} · {item.channel} {item.partner} · Launch {item.launch}</p>
    <p>{item.url}</p>
    <h2>Decision history · {statusInfo[item.status][0]}</h2>
    {decisions.map((d,i)=><section key={i}>
      <strong>{statusInfo[d.status||item.status][0]} · v{d.version} · {d.actor || d.by} · {timestamp(d.at)}</strong>
      <p>{d.rationale}</p>{d.validThrough && <p>Valid through {d.validThrough} Pacific time</p>}
    </section>)}
    {item.versions.map(v=><section key={v.number}>
      <h2>Version {v.number} · {timestamp(v.at)}</h2>
      <p>{v.copy}</p><p><b>Evidence · </b>{v.evidence}</p>
      {v.proof && <p>Proof · {v.proof.name} · {v.proof.id}</p>}
      {v.note && <p>Revision · {v.note}</p>}
      <p>{v.policyVersion} · AI {v.aiPreflight?.state || 'not run'} {v.aiPreflight?.model}</p>
      {v.findings.map(f=><p key={f.id}>Rule · {f.title} · {f.excerpt} · {v.dispositions?.[f.id]?.outcome||'Flagged'}</p>)}
      {v.aiPreflight?.findings?.map(f=><p key={f.id}>AI · {f.title} · {f.quote} · {v.aiDispositions?.[f.id]?.outcome||'Flagged'}</p>)}
      {item.changes?.filter(c=>c.version===v.number).map((c,i)=><p key={i}>Requested change · {c.note}</p>)}
      {v.aiPreflight?.comparison?.rows?.map((r,i)=><p key={i}>Comparison · {r.status} · {r.title} · {r.reason}</p>)}
    </section>)}
    {[...(item.pastDecisions||[]),item].map((record,i)=>record.placement && <section key={i}>
      <h2>Affiliate checks</h2>
      {record.placement.observations.map(o=><p key={o.id}>v{o.approvedVersion} · {timestamp(o.at)} · {o.matchesCopy && o.matchesPlacement?'Matched':'Discrepancy'} · {o.url}<br/>{o.copy}<br/>{o.note}</p>)}
      {record.placement.followups.map(c=><section key={c.reference}><b>{c.reference} · {caseStages[caseStage(c)][0]}</b>
        {c.hold && <p>Hold · {timestamp(c.hold.placedAt)} · {c.hold.reason}</p>}
        {c.corrections?.map(f=><p key={f.id}>Correction · {timestamp(f.at)} · {f.note} · {f.proof?.name}<br/>{f.url}<br/>{f.copy}</p>)}
        {c.hold?.releasedAt && <p>Released · {timestamp(c.hold.releasedAt)} · {c.hold.releaseReason}</p>}
      </section>)}
    </section>)}
    <h2>Activity</h2>{item.activity.map((e,i)=><p key={i}>{timestamp(e.at)} · {e.actor||e.role} · {e.type} · v{e.version} {e.disposition?.note||e.note}</p>)}
    <footer>Internal review summary · See the JSON record and original files for complete evidence.</footer>
  </article>;
}
