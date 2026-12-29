import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon, useWorkspaceUi } from '../../ui.jsx';
import { latest } from '../../shared.js';

function draftFields(item) {
  const form = document.querySelector('#main textarea[name=copy]')?.form;
  if (!form) throw new Error('Open a creative draft first.');
  return {
    product: item?.product || form.elements.product.value, channel: item?.channel || form.elements.channel.value,
    copy: form.elements.copy.value.trim(), evidence: form.elements.evidence.value.trim(),
  };
}

function Reply({ turn }) {
  const [copied, setCopied] = useState('');
  async function copy() {
    try { await navigator.clipboard.writeText(turn.rewrite); setCopied('Copied'); }
    catch { setCopied('Select the text to copy manually'); }
  }
  return <article className="chat-turn ai-turn">
    <p className="chat-question">{turn.question}</p>
    <small>{turn.model} · {turn.version ? 'Version ' + turn.version : 'Draft'} · {turn.includedProof ? 'With proof' : 'Text only'}</small>
    <p>{turn.answer}</p>
    {turn.findings.map((issue, i) => <section className="ai-issue" key={i}>
      <strong>{issue.title}</strong>
      <small>{{copy:'Creative copy', proof:'Proof · verify visually', missing:'Missing information'}[issue.source]}</small>
      {issue.quote && <blockquote>{issue.quote}</blockquote>}
      <p>{issue.why}</p><b>Suggested fix</b><p>{issue.fix}</p>
      {issue.url && <a className="source" href={issue.url} target="_blank" rel="noopener noreferrer">{issue.label} ↗</a>}
    </section>)}
    {turn.rewrite && <section className="ai-rewrite">
      <strong>Suggested copy</strong>
      <small>{turn.wordCount} words{turn.overLimit ? ' · Exceeds requested length' : ''}</small>
      <p>{turn.rewrite}</p>
      {turn.restoredDisclosure && <small>ClearPath restored the original disclosure. Check its placement.</small>}
      {turn.rewriteChecks?.length > 0 && <p className="ai-error">Preflight still flags {turn.rewriteChecks.join(', ')}.</p>}
      {turn.changedDisclosure ? <p className="ai-error">The original disclosure changed. Request a rewrite that keeps it verbatim before copying.</p> :
        <button className="guide-inline" onClick={copy}><Icon name="copy" />{copied || 'Copy suggestion'}</button>}
    </section>}
    <small>Verify claims and evidence before use. Only Compliance can approve.</small>
  </article>;
}

export default function CreativeReview({ item, screen, visible }) {
  const { api, busy } = useWorkspaceUi();
  const draft = screen === 'intake' || screen === 'revise';
  const version = item && latest(item);
  const [turns, setTurns] = useState([]);
  const [input, setInput] = useState('');
  const [includeProof, setIncludeProof] = useState(false);
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const scroller = useRef();
  const update = useRef(0);
  const last = turns.at(-1);

  useEffect(() => {
    if (!draft) return;
    const main = document.getElementById('main');
    function invalidate(e) {
      if (!e.target.matches('[name=copy],[name=evidence],[name=channel],[name=product],[data-guide=sample]')) return;
      update.current++;
      setTurns([]);
      setError('');
    }
    main.addEventListener('input', invalidate);
    return () => main.removeEventListener('input', invalidate);
  }, [draft]);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!visible || !el) return;
    const section = el.querySelector('.ai-pending, .ai-error') || el.querySelector('.ai-turn:last-of-type');
    el.scrollTop = section ? section.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - 8 : 0;
  }, [turns, pending, error, visible]);

  async function ask(text) {
    const question = text.trim();
    if (!question || pending || busy) return;
    const revision = update.current;
    setError('');
    try {
      const scope = draft ? { draft: draftFields(item) } : { id: item.id, version: version.number, revision: item.revision };
      if (draft && !scope.draft.copy) throw new Error('Enter creative copy in the draft first.');
      // Keep follow-ups bounded. Only the preceding exchange from this creative is included.
      const history = last && last.includedProof === includeProof ?
        Array.from([last.question, last.answer, last.rewrite, ...last.findings.map(f => f.title + ' ' + f.fix)].join('\n')).slice(0, 1200).join('') : '';
      setPending(question);
      const result = await api({ action:'ai_review', ...scope, question, history, includeProof });
      if (draft && (revision !== update.current || JSON.stringify(scope.draft) !== JSON.stringify(draftFields(item)))) {
        throw new Error('The draft changed while AI was reviewing it. Run another review.');
      }
      setTurns(old => [...old.slice(-4), { ...result, question }]);
      setInput('');
    } catch (failure) { setError(failure.message); }
    finally { setPending(''); }
  }

  return <div className="guide-chat ai-review">
    <div className="chat-thread" ref={scroller} role="log" aria-label="Creative analysis" aria-live="polite">
      <div className="chat-welcome"><Icon name="sparkle" /><strong>{draft ? 'Review draft copy' : 'Review version ' + version.number}</strong>
        <p>Check claims against offer evidence, flag missing details and suggest a rewrite for human review.</p>
      </div>
      {!last && !pending && <div className="ai-intro">
        <strong>What goes to OpenAI</strong>
        <p>Your question, recent context, copy, evidence, product, channel, status and open checks. Only share authorized material. Remove personal data and credentials.</p>
        <small>{draft ? 'Drafts are text only. Save a version to review an attached file.' : 'Files are excluded unless you select the proof below.'}</small>
      </div>}
      {turns.map((turn,i) => <Reply key={i + ':' + turn.question + turn.remaining} turn={turn} />)}
      {pending && <div className="ai-pending"><p className="chat-question">{pending}</p><strong>Reviewing with OpenAI…</strong></div>}
      {error && <p className="ai-error" role="alert">{error}</p>}
    </div>
    <div className="chat-bottom">
      {!draft && version.proof && <label className="check-field ai-proof"><input type="checkbox" checked={includeProof} disabled={!!pending}
        onChange={event => setIncludeProof(event.target.checked)} />Include proof · {version.proof.name}</label>}
      <div className="chat-prompts">
        <button disabled={busy || !!pending} onClick={() => ask('Review this creative for compliance risks and suggest specific fixes and revised copy.')}>Review creative</button>
        <button disabled={busy || !!pending} onClick={() => ask('Which claims lack supporting evidence? What should I request?')}>Check evidence</button>
      </div>
      <form className="chat-entry" onSubmit={e => { e.preventDefault(); ask(input); }}>
        <input aria-label="Ask about this creative" placeholder={last ? 'Ask a follow-up…' : 'Ask about this creative…'}
          maxLength={700} value={input} disabled={!!pending} autoComplete="off" onChange={e => setInput(e.target.value)} />
        <button type="submit" aria-label="Send to OpenAI" disabled={!!pending || busy || !input.trim()}><Icon name="send" /></button>
      </form>
      <small>Sends to OpenAI · {last ? last.remaining + ' workspace requests left today' : 'Human decision required'}</small>
    </div>
  </div>;
}
