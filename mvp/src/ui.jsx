import { useEffect, createContext, useContext, useState } from 'react';
import { statusInfo, textFields } from './shared.js';

const paths = {
  rules: "M3 6h4m4 0h10M3 12h11m4 0h3M3 18h4m4 0h10M7 4h4v4H7zM14 10h4v4h-4zM7 16h4v4H7z",
  bell: 'M5 10a7 7 0 0 1 14 0v4l2 3H3l2-3zM10 20a2.5 2.5 0 0 0 4 0',
  chart: 'M3 3v18h18M8 16v-5m5 5V5m5 11V8',
  guide: 'M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM14 3v18M7 8h4m-4 4h3',
  sparkle: 'M10 3c0 6 2 9 8 9-6 0-8 3-8 9 0-6-2-9-8-9 6 0 8-3 8-9ZM19 2v6m-3-3h6',
  close: 'M5 5l14 14M19 5L5 19',
  locate: 'M12 2v4m0 12v4M2 12h4m12 0h4M12 4a8 8 0 1 0 .001 0M12 10a2 2 0 1 0 .001 0',
  send: 'M12 19V5m-6 6 6-6 6 6',
  shield: 'M12 3 4 6v5c0 5 3 8 8 10 5-2 8-5 8-10V6z M8 12l3 3 5-6',
  queue: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h8',
  arrow: 'M4 12h15m-6-6 6 6-6 6', back: 'M20 12H5m6 6-6-6 6-6', plus: 'M12 5v14M5 12h14',
  clock: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zm0 4v5l3 2', check: 'm5 12 4 4L19 6',
  chat: 'M20 11a7 7 0 0 1-7 7H8l-4 3v-6a7 7 0 0 1-1-4 7 7 0 0 1 7-7h3a7 7 0 0 1 7 7z',
  compare: 'M3 5h18v14H3zM12 5v14M6 10h3m6 0h3m-12 4h3m6 0h3',
  refresh: 'M3 10a9 9 0 1 1 2 7m-2-7V4m0 6h6',
  copy: 'M8 8h12v12H8z M16 8V6c0-1-1-2-2-2H6C5 4 4 5 4 6v8c0 1 1 2 2 2h2',
  link: 'M10 13a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-2 2m2 5a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l2-2',
  download: 'M12 3v12m-4-4 4 4 4-4M5 17v4h14v-4', flag: 'M5 21V4m0 1c5-5 9 5 14 0v10c-5 5-9-5-14 0',
};

export const WorkspaceUi = createContext(null);
export const useWorkspaceUi = () => useContext(WorkspaceUi);
export function Icon({ name }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
export function Button({ children, glyph, variant = 'primary', type = 'button', ...props }) {
  const { busy } = useWorkspaceUi();
  return <button type={type} className={'button ' + variant} disabled={busy} {...props}>{glyph && <Icon name={glyph} />}{children}</button>;
}
export function ReviewButton() {
  const { openReview } = useWorkspaceUi();
  return <Button variant="secondary" glyph="sparkle" onClick={openReview}>AI review</Button>;
}
export function Back({ children, onClick }) {
  return <Button className="back" glyph="back" onClick={onClick}>{children}</Button>;
}
export function Refresh({ variant = 'secondary' }) {
  const { refresh } = useWorkspaceUi();
  return <Button glyph="refresh" variant={variant} onClick={() => refresh(true)}>Refresh</Button>;
}
export function Intro({ kicker, title, detail, children }) {
  return <header className="intro"><div>{kicker && <div className="eyebrow">{kicker}</div>}<h1>{title}</h1><p>{detail}</p></div><div className="intro-actions">{children}</div></header>;
}
export function Panel({ title, children }) {
  return <section className="panel"><div className="panel-head"><h2>{title}</h2></div><div className="panel-body">{children}</div></section>;
}
export function Badge({ color, children }) {
  return <span className={'badge ' + color}>{children}</span>;
}
export function Status({ item }) {
  const [label, color] = statusInfo[item.status];
  return <Badge color={color}>{label}</Badge>;
}
export function Copy({ children }) {
  return <div className="copy">{children}</div>;
}
export function Term({ label, children }) {
  return <div><dt>{label}</dt><dd>{children || '—'}</dd></div>;
}
export function Field({ label, name, value = '', rows, options, required = false, type = 'text', limit, ...props }) {
  const common = { name, required, defaultValue: value, ...props };
  return <label>{label}{options ? <select {...common}>{options.map(option => <option key={option}>{option}</option>)}</select>
    : rows ? <textarea {...common} rows={rows} maxLength={limit || 1600} />
    : <input {...common} type={type} maxLength={limit || 140} />}</label>;
}
export function Notice({ tone = 'warn', className = '', children }) {
  return <div className={['notice-box', tone, className].join(' ')}><Icon name={tone === 'clear' ? 'check' : 'flag'} /><div>{children}</div></div>;
}
export function ProofField({ previous, label = 'Creative proof (optional)' }) {
  return <><label>{label}<input name="proofFile" type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" />
    <small>PDF, PNG or JPEG up to 2 MB.</small></label>
    {previous && <label className="check-field"><input name="keepProof" type="checkbox" />Keep the previous proof if no replacement is selected</label>}</>;
}
function ImageProof({proof}) {
  const {loadProof,openProof}=useWorkspaceUi();
  const [src,setSrc]=useState('');
  useEffect(()=>{
    let active=true, objectUrl;
    loadProof(proof.id).then(({url})=>{
      if(!active) URL.revokeObjectURL(url);
      else { objectUrl=url; setSrc(url); }
    }).catch(()=>{ if(active) setSrc('error'); });
    return ()=>{ active=false; if(objectUrl) URL.revokeObjectURL(objectUrl); };
  },[proof.id]);
  if(!src || src==='error') return <small>{src?'Preview unavailable. Download the original to verify.':'Loading artwork…'}</small>;
  return <button type="button" className="inline-proof" onClick={()=>openProof(proof.id,true)} aria-label={'Enlarge '+proof.name}>
    <img src={src} alt={proof.name}/></button>;
}
export function Proof({ proof, inline=true }) {
  const { openProof } = useWorkspaceUi();
  if (!proof) return null;
  return <>{inline && proof.type.startsWith('image/') && <ImageProof key={proof.id} proof={proof}/>}
    <div className="proof-row"><div><strong>{proof.name}</strong><small>{Math.max(1, Math.ceil(proof.size / 1024))} KB · Saved with this version</small></div>
    <div className="form-actions">{proof.type.startsWith('image/') && <Button glyph="file" variant="secondary" onClick={() => openProof(proof.id, true)}>View proof</Button>}
      <Button glyph="download" variant="secondary" onClick={() => openProof(proof.id, false)}>Download proof</Button></div></div></>;
}
export function ActionRow({ label, glyph = 'arrow', error, children }) {
  return <div className="form-end"><p className="form-error" role="alert">{error}</p>{children}
    <Button type="submit" glyph={glyph}>{label}</Button></div>;
}
export function CommandForm({ action, item, label, glyph, children }) {
  const [error, setError] = useState('');
  const { mutate } = useWorkspaceUi();
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = textFields(form);
    if (form.elements.confirmed) input.confirmed = form.elements.confirmed.checked;
    if (action === 'revise') input.keepProof = Boolean(form.elements.keepProof?.checked);
    setError('');
    try { await mutate(action, item, input, form); } catch (failure) { setError(failure.message); }
  }
  return <form data-command={action} className="fields stack" onSubmit={submit}>{children}<ActionRow label={label} glyph={glyph} error={error} /></form>;
}

export function Pages({ workspace, filters, setFilters }) {
  const { page, count, pageSize } = workspace;
  if (count <= pageSize) return null;
  const change = next => { setFilters({ ...filters, page: next }); window.scrollTo(0, 0); };
  return <div className="pagination"><small>{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, count)} of {count}</small>
    <div className="form-actions"><Button variant="secondary" disabled={page === 1} onClick={() => change(page - 1)}>Previous</Button>
      <Button variant="secondary" disabled={page * pageSize >= count} onClick={() => change(page + 1)}>Next</Button></div></div>;
}
