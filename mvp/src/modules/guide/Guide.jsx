import CreativeReview from '../ai-review/CreativeReview.jsx';
import { useImperativeHandle, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../../ui.jsx';
import { roleNames } from '../../shared.js';
import { plan, practiceProgress } from './steps.js';
import { explain, interpret } from './agent.js';

const key = id => 'clearpath-walkthrough:v1:' + id;
export function rememberGuide(id, value) {
  if (!id) return;
  try { sessionStorage.setItem(key(id), value); } catch { /* Private browsing */ }
}
function remembered(id) {
  try { return id ? sessionStorage.getItem(key(id)) : null; } catch { return null; }
}
function target(selector) {
  return selector && document.querySelector(selector);
}

// Observe the presence of controls only. No screen recording, input collection or form automation.
function controls() {
  const has = selector => Boolean(document.querySelector('#main ' + selector));
  return {
    command: target('#main [data-command]')?.dataset.command || '',
    scanned: has('#draft-findings h3'), editor: has('fieldset'), invite: has('.invite'),
    mapped: has('.map-grid'), preview: has('.selection-bar'), links: has('[data-guide=marketing]'),
    guidedCase: has('[data-guide=case]'), row: has('.placement-row'),
  };
}
function reveal(el, focus = false) {
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const guide = document.getElementById('guide-dock');
  const bottom = window.matchMedia('(max-width: 920px)').matches && guide ? guide.getBoundingClientRect().top : innerHeight;
  if (rect.top < 24 || rect.bottom > bottom - 24 || rect.left < 0 || rect.right > innerWidth) {
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    if (bottom < innerHeight) window.scrollBy(0, (innerHeight - bottom) / 2);
  }
  if (focus && el.matches('button,a,input,textarea,select')) el.focus({ preventScroll: true });
}
function Chat({ context, current, show }) {
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState([]);
  const [pending, setPending] = useState(false);
  const last = useRef();
  const request = useRef();
  useEffect(() => () => request.current?.abort(), []);
  useLayoutEffect(() => {
    if (last.current) last.current.scrollTop = last.current.scrollHeight;
  }, [turns, pending]);
  async function ask(text, intent) {
    const question = text.trim();
    if (!question || pending) return;
    setInput('');
    setPending(true);
    const controller = new AbortController();
    request.current = controller;
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const topic = intent || await interpret(question, controller.signal);
      const answer = explain(topic, context, current);
      setTurns(old => [...old.slice(-7), { question, ...answer }]);
    } finally { clearTimeout(timer); setPending(false); }
  }
  const { item, screen } = context;
  const prompts = [['What should I do next?', 'next'],
    ...(screen === 'placement' ? [['What’s the placement status?', 'placement']] :
      item ? [['What blocks approval?', 'approve'], ['Explain the findings', 'finding'], ['Who owns this?', 'assignment']] :
      screen === 'team' ? [['How do I set permissions?', 'team']] :
      screen === 'intake' ? [['Which proof can I attach?', 'proof'], ['What does preflight check?', 'finding']] :
      [['How do I import Excel?', 'import'], ['How are reviews assigned?', 'assignment']])];
  return <div className="guide-chat">
    <div className="chat-thread" ref={last} role="log" aria-live="polite">
      <div className="chat-welcome"><Icon name="sparkle" /><strong>Ask about this workflow</strong>
        <p>I can explain a blocker or show you where to click. You make every decision.</p></div>
      {turns.map((turn, i) => <div className="chat-turn" key={i}>
        <p className="chat-question">{turn.question}</p><p>{turn.text}</p>
        {target(turn.target) && <button className="guide-inline" onClick={() => show(turn)}><Icon name="locate" />Show me</button>}
      </div>)}
      {pending && <p role="status">Checking your question…</p>}
    </div>
    <div className="chat-bottom"><div className="chat-prompts">{prompts.map(([q, intent]) =>
      <button key={intent} disabled={pending} onClick={() => ask(q, intent)}>{q}</button>)}</div>
      <form className="chat-entry" onSubmit={e => { e.preventDefault(); ask(input); }}>
        <input placeholder="Ask about ClearPath…" aria-label="Ask ClearPath" maxLength={320} value={input} autoComplete="off" onChange={e => setInput(e.target.value)} />
        <button type="submit" aria-label="Send question" disabled={pending || !input.trim()}><Icon name="send" /></button>
      </form>
      <small>Workflow help · Questions stay in this tab.</small>
    </div>
  </div>;
}

export default function Guide({ ref, ...props }) {
  const { screen, workspaceId, workspace, item, mode } = props;
  const saved = remembered(workspaceId);
  const [practice, setPractice] = useState(saved === 'practice' || saved === 'paused-practice');
  const [open, setOpen] = useState(saved === 'practice' || saved === 'open' ||
    (!workspace && mode === 'demo' && new URLSearchParams(location.search).get('walkthrough') === '1'));
  const [tab, setTab] = useState('guide');
  const [ui, setUi] = useState({});
  const [cursor, setCursor] = useState({ key: '', index: 0 });
  const [spot, setSpot] = useState(null);
  const [compact, setCompact] = useState(false);
  const [missing, setMissing] = useState(false);
  const scroll = useRef();
  const trigger = useRef();
  const close = useRef();
  const context = { ...props, ui, practice };
  const guide = plan(context);
  const progress = practiceProgress(context);
  const finished = guide.name === 'Placement verified' || guide.name === 'Decision recorded';
  const page = [screen, item?.id, item?.revision, workspace?.teamRevision, guide.name, ui.command,
    ui.scanned, ui.editor, ui.invite, ui.mapped, ui.preview, ui.links, ui.guidedCase, ui.row].join(':');
  const position = cursor.key === page ? Math.min(cursor.index, guide.steps.length - 1) : 0;
  const active = guide.steps[position];
  const spotActive = spot?.key === page;
  const selector = spotActive ? spot.target : active.target;
  const update = index => { setSpot(null); setCursor({ key: page, index }); };
  function toggle(next) {
    setOpen(next);
    setCompact(false);
    if (finished && !next) setPractice(false);
    rememberGuide(workspaceId, practice && !finished ? (next ? 'practice' : 'paused-practice') : (next ? 'open' : 'closed'));
    if (!next) requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }
  useLayoutEffect(() => {
    if (!open) return;
    const read = () => {
      const next = controls();
      setUi(prev => Object.keys(next).every(k => prev[k] === next[k]) ? prev : next);
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.getElementById('main'), { childList: true, subtree: true, attributes: true, attributeFilter: ['data-command'] });
    return () => observer.disconnect();
  }, [open, screen, item?.revision]);
  useEffect(() => {
    if (!open) return;
    const escape = event => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) toggle(false);
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [open, practice, workspaceId, finished]);
  useLayoutEffect(() => {
    if (!open || tab !== 'guide') return;
    if (scroll.current) scroll.current.scrollTop = 0;
    const node = target(selector);
    setMissing(!node);
    if (!node) return;
    node.classList.add('guide-target');
    const frame = requestAnimationFrame(() => reveal(node));
    function advance() {
      if (!spotActive && active.advance && position + 1 < guide.steps.length) update(position + 1);
    }
    node.addEventListener('click', advance);
    return () => {
      cancelAnimationFrame(frame);
      node.classList.remove('guide-target');
      node.removeEventListener('click', advance);
    };
  }, [open, tab, page, selector, position, compact, spotActive]);
  function show(turn) {
    const index = guide.steps.findIndex(s => s.target === turn.target);
    if (index >= 0) update(index);
    else setSpot({ key: page, target: turn.target, body: turn.text });
    setTab('guide');
    setCompact(false);
    requestAnimationFrame(() => reveal(target(turn.target), true));
  }
  const creative = Boolean(workspace && (screen === 'intake' || (item && ['detail', 'revise', 'compare'].includes(screen))));
  useImperativeHandle(ref, () => ({ review() { toggle(true); setTab('review'); } }));
  useLayoutEffect(() => {
    if (!creative && tab === 'review') setTab('guide');
  }, [creative, tab]);
  if (!open) return <button ref={trigger} className="guide-trigger" aria-label="Help and AI guide" aria-expanded="false" onClick={() => {
    toggle(true); requestAnimationFrame(() => close.current?.focus({ preventScroll: true }));
  }}><Icon name="guide" />{practice ? 'Resume walkthrough' : 'Help & AI'}</button>;
  const total = guide.steps.length;
  const display = workspace ? roleNames[workspace.role] + (item ? ' · ' + item.reference : '') : 'Getting started';
  return <aside aria-label="ClearPath help" id="guide-dock" className={'guide-panel' + (compact ? ' is-compact' : '')}>
    <div className="guide-head"><span className="guide-logo"><Icon name="guide" /></span><div><strong>ClearPath guide</strong><small>{display}</small></div>
      <button className="guide-collapse" aria-label={compact ? 'Expand guide' : 'Minimize guide'} onClick={() => setCompact(!compact)}>{compact ? '+' : '−'}</button>
      <button className="guide-close" ref={close} aria-label="Close guide" onClick={() => toggle(false)}><Icon name="close" /></button></div>
    <div className={'guide-tabs' + (creative ? ' has-review' : '')} role="group" aria-label="Help mode">
      <button aria-pressed={tab === 'guide'} onClick={() => setTab('guide')}><Icon name="guide" />Walkthrough</button>
      <button aria-pressed={tab === 'ask'} onClick={() => setTab('ask')}><Icon name="chat" />{creative ? 'Help' : 'Ask AI'}</button>
      {creative && <button aria-pressed={tab === 'review'} onClick={() => setTab('review')}><Icon name="sparkle" />Ask AI</button>}
    </div>
    <div className="guide-body" hidden={tab !== 'guide'}>
      <div className="guide-scroll" ref={scroll}>
        {progress && <div className="guide-stage">{progress}</div>}
        <div className="guide-progress"><span>{guide.name}</span><small>{position + 1} / {total}</small></div>
        <div className="guide-ticks" aria-hidden="true">{guide.steps.map((s,i) => <span className={i <= position ? 'filled' : ''} key={s.title} />)}</div>
        <div className="guide-current" aria-live="polite">
          <h2>{spotActive ? 'Here’s where to look' : active.title}</h2>
          <p>{spotActive ? spot.body : active.body}</p>
          {missing ? <small>That control is unavailable. Choose another step or check your access.</small>
          : (position + 1 < total || finished || spotActive) && <button className="guide-inline" onClick={() => reveal(target(selector), true)}><Icon name="locate" />Show me</button>}
        </div>
        {total > 1 && <ol className="guide-list">{guide.steps.map((s,i) => <li key={s.title}>
          <button aria-current={!spotActive && i === position ? 'step' : undefined} onClick={() => update(i)}>
            <span>{i + 1}</span>{s.title}</button></li>)}</ol>}
        <small className="guide-hint">Use the highlighted control in the app. The guide follows your progress.</small>
      </div>
      <div className="guide-foot"><button disabled={!position && !spotActive} onClick={() => update(spotActive ? position : position-1)}><Icon name="back" />Back</button>
        {spotActive ? <button onClick={() => update(position)}>Return to steps</button> :
          position + 1 < total ? <button onClick={() => update(position+1)}>Next step<Icon name="arrow" /></button> :
          finished ? <button onClick={() => toggle(false)}>Finish guide<Icon name="check" /></button> :
          <button disabled={missing} onClick={() => reveal(target(selector), true)}><Icon name="locate" />Show me</button>}</div>
    </div>
    {creative && <div hidden={tab !== 'review'} className="guide-assistant">
      <CreativeReview key={[screen, item?.id, item?.revision, workspace.teamRevision].join(':')} item={item} screen={screen} visible={tab === 'review'} />
    </div>}
    <div hidden={tab !== 'ask'} className="guide-assistant">
      <Chat key={page} context={context} current={active} show={show} />
    </div>
  </aside>;
}
