import { useState } from 'react';
import { Badge, Button, Intro, Notice, Panel, useWorkspaceUi } from '../../ui.jsx';
import { download, readProof } from '../../shared.js';

export default function Imports({ go, demo }) {
  const { api, mutate, busy, workspace: { total: workspaceTotal } } = useWorkspaceUi();
  const [upload, setUpload] = useState(null);
  const [preview, setPreview] = useState(null);
  const [selected, setSelected] = useState([]);
  const [mapping, setMapping] = useState({});
  const [header, setHeader] = useState(1);
  const [sheet, setSheet] = useState('');
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const valid = preview?.rows.filter(r => !r.issue).map(r => r.row) || [];
  const duplicates = preview?.rows.filter(r => r.duplicate).length || 0;
  const fixes = (preview?.rows.length || 0) - valid.length - duplicates;
  async function inspect(source, options) {
    setError('');
    setDirty(true);
    try {
      const result = await api({ action: 'preview_import', ...source, ...options });
      setPreview(result);
      setSheet(result.sheet);
      setMapping(result.mapping);
      setSelected(result.rows.filter(r => !r.issue).map(r => r.row));
      setDirty(false);
    } catch (failure) { setError(failure.message); }
  }
  function load(source) {
    setHeader(1); setSheet(''); setPreview(null); setUpload(source);
    return inspect(source, { header: 1 });
  }
  async function template(sample) {
    setError('');
    try {
      const { data } = await api({ action: 'template', sample });
      if (sample) return load({ filename: 'Marketing reviews.xlsx', data });
      const blob = new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))],
        { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      download(URL.createObjectURL(blob), 'ClearPath-reviews.xlsx');
    } catch (failure) { setError(failure.message); }
  }
  async function commit() {
    setError('');
    try { await mutate('import_reviews', null, { ...upload, sheet, header, mapping, policyVersion:preview.policyVersion, rows: selected }); }
    catch (failure) { setError(failure.message); }
  }
  return <><Intro title="Import reviews" detail="Bring an existing tracker into the review queue.">
    <Button variant="secondary" glyph="download" onClick={() => template(false)}>Excel template</Button>
    {demo && <Button data-guide="workbook" glyph="file" onClick={() => template(true)}>Try sample workbook</Button>}</Intro>
    <div className="form-stack import-flow">
      <Panel title="1 · Select your tracker"><div className="fields">
        <label>Excel or CSV file<input disabled={busy} type="file" accept=".xlsx,.csv" onChange={async event => {
          const file = event.target.files[0];
          if (!file) return;
          event.target.value = '';
          setPreview(null); setUpload(null); setError('');
          try {
            if (file.size > 2000000) throw new Error('Choose a file up to 2 MB.');
            await load({ filename: file.name, data: await readProof(file) });
          } catch (failure) { setError(failure.message); }
        }} /><small>Up to 250 rows and 2 MB. Use values in place of formulas.</small></label>
        <div className="import-help"><strong>{upload?.filename || 'One creative per row'}</strong>
          <small>Include the title, product, channel, launch date, creative copy and evidence. Affiliate rows also need a partner and URL.</small>
          <small>Leave consumer and applicant information out of the tracker.</small></div>
      </div>
      {preview && <div className="form-actions sheet-controls">
        <label className="filter">Sheet<select disabled={busy} value={sheet} onChange={e => { setSheet(e.target.value); inspect(upload, { sheet: e.target.value, header }); }}>
          {preview.sheets.map(s => <option key={s}>{s}</option>)}</select></label>
        <label className="filter">Header row<input disabled={busy} type="number" min="1" max="30" value={header || ''}
          onChange={e => { setHeader(Number(e.target.value)); setDirty(true); }} /></label>
        <Button variant="secondary" onClick={() => inspect(upload, { sheet, header })}>Read headers</Button>
      </div>}</Panel>
      {preview && <Panel title="2 · Match columns">
        <div className="fields map-grid">{Object.entries(preview.fields).map(([key, label]) =>
          <label key={key}>{label}{preview.required.includes(key) && ' *'}
            <select disabled={busy} value={mapping[key] || ''} onChange={e => { setMapping({ ...mapping, [key]: e.target.value }); setDirty(true); }}>
              <option value="">{preview.required.includes(key) ? 'Select column' : 'Skip'}</option>
              {Object.entries(preview.columns).map(([i, text]) => <option key={i} value={i}>{Number(i) + 1} · {text}</option>)}
            </select></label>)}</div>
        <div className="form-actions sheet-controls"><Button data-guide="preview" variant={dirty ? 'primary' : 'secondary'} glyph="refresh"
          onClick={() => inspect(upload, { sheet, header, mapping })}>Update preview</Button>
          <small>{dirty ? 'Refresh the preview to apply changes.' : preview.issue || 'Required fields are marked with *.'}</small></div>
      </Panel>}
      {preview && !dirty && !preview.issue && <Panel title="3 · Review and import">
        {demo && <small>Demo capacity · {16 - workspaceTotal} reviews remaining</small>}
        <Notice><strong>Prior decisions stay with the source record.</strong>
          <p>Each selected creative gets a new compliance review. A previous approval cannot authorize publication here.</p></Notice>
        <div className="selection-bar"><strong>{selected.length} of {preview.rows.length} selected</strong>
          <small>{fixes} {fixes === 1 ? 'needs a fix' : 'need fixes'} · {duplicates} {duplicates === 1 ? 'duplicate' : 'duplicates'} skipped</small></div>
        <div className="table-wrap import-table"><table><thead><tr><th><input type="checkbox" aria-label="Select all valid rows"
          disabled={!valid.length || busy} checked={!!valid.length && selected.length === valid.length} onChange={e => setSelected(e.target.checked ? valid : [])} /></th>
          <th>Row</th><th>Creative</th><th>Prior status</th><th>Validation</th></tr></thead>
          <tbody>{preview.rows.map(row => <tr key={row.row}><td><input type="checkbox" aria-label={'Select row ' + row.row}
            checked={selected.includes(row.row)} disabled={!!row.issue || busy} onChange={e => setSelected(e.target.checked ?
              [...selected, row.row] : selected.filter(n => n !== row.row))} /></td>
            <td>{row.row}</td><td>{row.title || 'Untitled'}<small>{[row.product, row.channel, row.launch].filter(Boolean).join(' · ')}</small></td>
            <td>{row.status || '—'}</td><td>{row.issue ? <span className="overdue">{row.issue}</span> :
              <Badge color={row.findings ? 'amber' : 'teal'}>{row.findings ? row.findings + ' flagged' : 'Ready'}</Badge>}</td>
          </tr>)}</tbody></table></div>
        <div className="sheet-controls form-actions"><Button data-guide="commit" disabled={busy || !selected.length || (demo && selected.length > 16 - workspaceTotal)} glyph="arrow" onClick={commit}>
          Import {selected.length} {selected.length === 1 ? 'review' : 'reviews'}</Button><Button variant="bare" onClick={() => go('queue')}>Cancel</Button></div>
      </Panel>}
      {busy && <p role="status">Processing workbook…</p>}{error && <p role="alert" className="form-error">{error}</p>}
    </div></>;
}
