import { useState } from 'react';
import { Back, Badge, Button, Intro, Panel, useWorkspaceUi } from '../../ui.jsx';
import { timestamp } from '../../shared.js';
import { conditions, Details } from './Rules.jsx';

const builtins={
  payment:'Flags amounts such as $199/month or $50 per month.',
  card:'Flags percentage APR offers and “no annual fee”.',
  mortgage:'Flags guaranteed approval, government endorsements and prequalification guarantees.',
  affiliate:'Flags copy without recognized commission, compensation or sponsorship language.',
};
const blank={title:'',guidance:'',channel:'',partner:'',phrases:[],condition:'contains',enabled:true,severity:'High',label:'',source:''};

function Verdict({name,flag,detail}) {
  return <div><small>{name}</small><strong>{detail || (flag?'Flagged':'No flag')}</strong>
    {flag && <p>{flag.excerpt ? '“'+flag.excerpt+'”':'Required wording missing'}</p>}</div>;
}

export default function Editor({edit,library,close,workspace}) {
  const {mutate,flash,busy}=useWorkspaceUi();
  const products=workspace.me.products;
  const [entry,setEntry]=useState(edit.entry);
  const [revision,setRevision]=useState(edit.revision);
  const [rule,setRule]=useState(edit.base || {...blank,products});
  const [dirty,setDirty]=useState(Boolean(edit.restore));
  const [sample,setSample]=useState({copy:'',channel:rule.channel||'Web',product:rule.products[0],partner:rule.partner||''});
  const [source,setSource]=useState('');
  const [result,setResult]=useState(null);
  const [error,setError]=useState('');
  const [reason,setReason]=useState('');
  const [discard,setDiscard]=useState(false);
  const [sampleChanged,setSampleChanged]=useState(false);
  const test=!dirty && !sampleChanged && entry.draft?.test;
  const needsPhrases=['contains','missing'].includes(rule.condition);
  const unchanged=entry.current && Object.keys(entry.current).every(k=>JSON.stringify(entry.current[k])===JSON.stringify(entry.draft?.rule[k]));
  const publishable=test?.inScope && !unchanged && (entry.current || rule.enabled);
  function change(fields){
    setRule({...rule,...fields});setDirty(true);setResult(null);setError('');setReason('');setDiscard(false);
    if(fields.channel!==undefined) setSample(s=>({...s,channel:fields.channel||s.channel,partner:''}));
    if(fields.partner!==undefined) setSample(s=>({...s,partner:fields.partner}));
    if(fields.products?.length && !fields.products.includes(sample.product)) setSample(s=>({...s,product:fields.products[0]}));
  }
  function sampleEdit(fields){
    setSample({...sample,...fields});setResult(null);setSampleChanged(true);setError('');
  }
  function example(){
    change({...blank,title:'Instant approval claims',products:[products[0]],phrases:['instant approval','approved instantly'],
      guidance:'Remove the approval promise or supply evidence supporting the claim.',label:'Offer standards'});
    setSource('');setSample({product:products[0],channel:'Web',partner:'',copy:'Apply today for instant approval.'});
  }
  async function run(action) {
    if(busy) return;
    setError('');
    const input={ruleRevision:revision,ruleId:entry.id};
    if(action==='save_rule'||action==='test_rule') input.rule={...rule,phrases:rule.phrases.map(s=>s.trim()).filter(Boolean)};
    if(action==='test_rule') input.sample=source?{id:source}:sample;
    if(action==='publish_rule') input.reason=reason;
    try{
      const response=await mutate(action,null,input);
      if(!response) return;
      const {library:next,ruleId,rulePreview}=response;
      if(action==='publish_rule') return close((rule.enabled?'Rule published':'Rule disabled')+' · '+next.version);
      if(action==='discard_rule') return close('Draft discarded. Published rules are unchanged.');
      const saved=next.entries.find(e=>e.id===ruleId);
      if(!saved?.draft) return close('The draft changed. Check the latest rule before editing.');
      setEntry(saved);setRevision(next.revision);setRule(saved.draft.rule);setDirty(false);
      if(action==='test_rule'){setResult(rulePreview);setSampleChanged(false);}
      else flash('Draft saved. Published rules are unchanged.');
    } catch(failure){setError(failure.message);}
  }
  function back(){
    if(!dirty || window.confirm('Leave without saving your latest edits?')) close();
  }
  function field(key){return {value:rule[key],onChange:e=>change({[key]:e.target.value})};}
  const options=values=>values.map(v=><option key={v}>{v}</option>);
  return <section className="rules">
    <Back onClick={back}>Rule management</Back>
    <Intro title={entry.id?'Edit rule':'Create rule'} detail={dirty?'Unsaved changes':entry.draft?'Draft saved by '+entry.draft.actor+' · '+timestamp(entry.draft.at):'Test your changes before publishing.'}>
      {!entry.id && workspace.mode==='demo' && <Button variant="bare" onClick={example}>Use example rule</Button>}
      <Button glyph="file" variant="secondary" onClick={()=>run('save_rule')}>Save draft</Button>
    </Intro>
    {error && <p className="rule-error" role="alert">{error}</p>}
    <form className="rule-editor" onSubmit={event=>event.preventDefault()}>
      <fieldset disabled={busy} className="column rule-col">
        <Panel title="1 · Define the rule">
          <div className="fields stack">
            <label>Rule name<input autoFocus maxLength={90} placeholder="e.g. Instant approval claims" {...field('title')}/></label>
            <label>Flag when<select {...field('condition')}>{Object.entries(conditions).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
            <label>{needsPhrases?'Phrases':'Additional phrases (optional)'}
              {builtins[rule.condition] && <small>{builtins[rule.condition]} {rule.condition==='affiliate'?'Additional phrases count as disclosures.':'Additional phrases also trigger a flag.'}</small>}
              <textarea rows={2} value={rule.phrases.join('\n')} onChange={e=>change({phrases:e.target.value.split('\n')})} placeholder="One phrase per line"/>
              <small>Up to 12 literal phrases, one per line. Capitalization and extra spaces are ignored.</small>
            </label>
            <fieldset><legend>Products</legend><div className="rule-checks">{products.map(p=><label key={p} className="check-field">
              <input type="checkbox" checked={rule.products.includes(p)} onChange={e=>change({products:e.target.checked?[...rule.products,p]:rule.products.filter(v=>v!==p)})}/>{p}</label>)}</div></fieldset>
            <div className="fields">
              <label>Channel<select value={rule.channel} onChange={e=>change({channel:e.target.value,partner:''})}><option value="">All channels</option>{options(library.channels)}</select></label>
              <label>Priority<select {...field('severity')}><option value="High">High</option><option value="Review">Standard review</option></select></label>
            </div>
            {rule.channel==='Affiliate' && <label>Affiliate partner (optional)<input placeholder="All partners" maxLength={100} {...field('partner')}/><small>Matches the exact partner name, ignoring capitalization.</small></label>}
            <label>Reviewer guidance<textarea rows={3} maxLength={640} placeholder="What should the reviewer check or ask Marketing to fix?" {...field('guidance')}/></label>
            <details open={!!edit.base?.source}><summary>Policy reference (optional)</summary>
              <label>Reference label<input maxLength={100} {...field('label')}/></label>
              <label>Reference URL<input type="url" placeholder="https://" maxLength={400} {...field('source')}/></label></details>
            <label className="check-field"><input type="checkbox" checked={rule.enabled} onChange={e=>change({enabled:e.target.checked})}/>Enabled when published</label>
            {entry.draft && <div className="form-actions">{discard ? <><span>Delete saved draft?</span><Button variant="secondary" onClick={()=>run('discard_rule')}>Confirm discard</Button><Button variant="bare" onClick={()=>setDiscard(false)}>Cancel</Button></> :
              <Button variant="bare" onClick={()=>setDiscard(true)}>Discard draft</Button>}</div>}
          </div>
        </Panel>
      </fieldset>
      <fieldset className="column rule-col" disabled={busy}>
        <Panel title="2 · Test the draft">
          <div className="fields stack">
            <label>Test with<select value={source} onChange={e=>{setSource(e.target.value);sampleEdit({});}}>
              <option value="">Paste creative copy</option>
              {library.examples.map(r=><option value={r.id} key={r.id}>{r.reference} · {r.title}</option>)}</select>
              {!!library.examples.length && <small>Or select a saved submission to check its latest copy. Up to 100 recent submissions shown.</small>}</label>
            {!source && <><div className="fields">
              <label>Test product<select value={sample.product} onChange={e=>sampleEdit({product:e.target.value})}>{options(products)}</select></label>
              <label>Test channel<select value={sample.channel} onChange={e=>sampleEdit({channel:e.target.value})}>{options(library.channels)}</select></label></div>
              {sample.channel==='Affiliate' && <label>Test partner<input maxLength={100} value={sample.partner} onChange={e=>sampleEdit({partner:e.target.value})}/></label>}
              <label>Test copy<textarea maxLength={5000} rows={3} placeholder="Paste the exact wording to check" value={sample.copy} onChange={e=>sampleEdit({copy:e.target.value})}/></label></>}
            <small>Testing saves the draft and result. It leaves submissions unchanged and uses no AI.</small>
            <Button data-guide="test-rule" glyph="compare" onClick={()=>run('test_rule')}>Test rule</Button>
            {test && <div className="rule-result" role="status">
              <div className="rule-title"><Badge color={test.inScope?'teal':'amber'}>{test.inScope?'Test complete':'Outside rule scope'}</Badge><small>{test.source}</small></div>
              {result && <small>{[result.product,result.channel,result.partner].filter(Boolean).join(' · ')}</small>}
              <div className="rule-verdict">
                <Verdict name="Published" flag={result?.previous || test.previous} detail={!entry.current?'No rule':!entry.current.enabled?'Disabled':null}/>
                <Verdict name="Draft" flag={result?.hit || test.matched} detail={!rule.enabled?'Disabled':!test.inScope?'Skipped':null}/>
              </div>
              {!test.inScope ? <p>Test a creative within the selected scope to publish.</p> : test.matched ? <p>{rule.guidance}</p> : <p>{rule.enabled?'No flag for this rule. Check a positive example too.':'This rule will stop flagging new copy.'}</p>}
              {result && source && <details><summary>View tested copy</summary><blockquote>{result.copy}</blockquote></details>}
            </div>}
          </div>
        </Panel>
        <Panel title="3 · Publish">
          <div className="fields stack">
            <p className="rule-hint">Changes apply to future submissions, imports and revisions in this workspace only. Past reviews keep their policy.</p>
            {entry.current && <details><summary>View current rule</summary><Details rule={entry.current}/></details>}
            {publishable ? <label>Reason for publishing<textarea rows={2} maxLength={400} placeholder="Document the change for other reviewers" value={reason} onChange={e=>setReason(e.target.value)}/></label> :
              <small>{test && unchanged?'No changes to publish.':!entry.current && !rule.enabled?'Enable this rule before publishing.':'Test the latest draft with an in-scope creative to unlock publishing.'}</small>}
            <Button data-guide="publish-rule" glyph="check" disabled={busy || !publishable || !reason.trim()} onClick={()=>run('publish_rule')}>{rule.enabled?'Publish rule':'Publish deactivation'}</Button>
          </div>
        </Panel>
      </fieldset>
    </form>
  </section>;
}
