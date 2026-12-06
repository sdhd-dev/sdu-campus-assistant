import { useEffect, useRef, useState } from 'react';
import { chatRequest, SESSION_EXPIRED } from './auth.js';
import { searchHash } from './SearchPanel.jsx';
import AppIcon from './AppIcon.jsx';
import './chat.css';

const WELCOME = { role: 'assistant', text: 'Найдём кабинет преподавателя, проверим часы работы службы или разберёмся с вопросом об SDU.' };
const EXAMPLES = [
  { title: 'Найти преподавателя', detail: 'По имени или фамилии', icon: 'directory', question: 'Как найти преподавателя?' },
  { title: 'Узнать о сервисах', detail: 'Контакты и часы работы SSC', icon: 'clock', question: 'Какие контакты и часы работы SSC?' },
  { title: 'Найти аудиторию', detail: 'Где находится E204?', icon: 'map', question: 'Где E204?' },
];
const MAX_MESSAGES = 100;
const compactScreen = () => Boolean(window.matchMedia?.('(max-width: 900px)')?.matches);
const resultTitle = item => item.name || item.code;

function ReplyText({ text }) {
  return text.split(/(\*\*[^*]+\*\*|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/gi).map((part, index) =>
    part.startsWith('**') && part.endsWith('**') ? <strong key={index}>{part.slice(2, -2)}</strong>
      : /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(part) ? <a key={index} href={`mailto:${part}`}>{part}</a> : part);
}
function referenceFor(item) {
  if (item.type === 'person') return { href: `#${searchHash(item.name, 1, '', 'directory')}`, label: 'В каталоге преподавателей', icon: 'directory' };
  if (item.is_service || item.type === 'service') return { href: `#services?${new URLSearchParams(item.is_service && item.code ? { slug: item.code } : { q: item.name || item.code })}`, label: 'Открыть сервис', icon: 'services' };
  return { href: `#${searchHash(item.code || item.name)}`, label: 'Открыть в поиске', icon: 'search' };
}
function Message({ message, onChoose, busy, messageRef }) {
  const single = message.results?.length === 1 ? message.results[0] : null;
  const reference = single ? referenceFor(single) : null;
  return <div ref={messageRef} className={`chat-message chat-message-${message.role}`}>
    {message.role === 'assistant' && <span className="chat-message-avatar" aria-hidden="true"><AppIcon name="chat" /></span>}
    <div className="chat-message-content">
      <span className="chat-speaker">{message.role === 'user' ? 'Вы' : 'Campus Assistant'}</span>
      <p lang={message.language} dir="auto">{message.role === 'assistant' ? <ReplyText text={message.text} /> : message.text}</p>
      {(message.results?.length > 1 || message.status === 'clarification' && single) && <ul className="chat-choices" aria-label="Уточните запись">
        {message.results.map(item => <li key={`${item.type}-${item.id}`}><button type="button" disabled={busy} onClick={() => onChoose(item)}>
          <AppIcon name={item.type === 'person' ? 'profile' : 'pin'} /><span>{resultTitle(item)}{item.type === 'room' && item.name && item.name !== item.code && ` · ${item.code}`}
            {item.type === 'person' && item.offices?.length > 0 && ` · ${item.offices.map(o => o.source_room).join(', ')}`}</span><AppIcon name="arrow" />
        </button></li>)}
      </ul>}
      {reference && <div className="chat-reference"><a href={reference.href}><AppIcon name={reference.icon} />{reference.label}<AppIcon name="arrow" /></a>
        {single.source?.startsWith('https://') && <a href={single.source} target="_blank" rel="noreferrer">Источник ↗</a>}
      </div>}
      {message.navigationTargets?.length > 0 && <div className="chat-reference chat-route-targets" aria-label="Маршруты к найденным местам">
        {message.navigationTargets.map(target => <a key={`${target.type}-${target.id || target.code}`} aria-label={`Построить маршрут: ${target.label} →`}
          href={`#/map?${new URLSearchParams({ type: target.type, ...(target.id ? { id: String(target.id) } : { code: target.code }), navigate: '1' })}`}>
          <span className="chat-route-icon"><AppIcon name="map" /></span><span><strong>{target.label}</strong><small>Построить маршрут</small></span><AppIcon name="arrow" />
        </a>)}
      </div>}
      {single && ['place', 'service'].includes(single.type) && !message.navigationTargets?.length && message.status !== 'clarification' && <p className="chat-location-note">Для этого места пока нет точки на карте.</p>}
      {message.sources?.length > 0 && <details className="chat-sources"><summary>Источники SDU<AppIcon name="chevron" /></summary>
        <ul>{message.sources.map(source => <li key={source.id}><a href={source.url} target="_blank" rel="noreferrer">{source.title} ↗</a></li>)}</ul>
      </details>}
    </div>
  </div>;
}

export default function ChatPanel({ csrfToken, canViewDirectory = false, onSignedOut }) {
  const welcome = canViewDirectory ? WELCOME : {role: 'assistant', text: 'Найдём аудиторию, построим маршрут или проверим часы работы службы кампуса.'};
  const [messages, setMessages] = useState([welcome]);
  const [draft, setDraft] = useState('');
  const [context, setContext] = useState(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(null);
  const [showJump, setShowJump] = useState(false);
  const controller = useRef(null);
  const heading = useRef(null);
  const input = useRef(null);
  const log = useRef(null);
  const latest = useRef(null);
  const followLatest = useRef(true);
  const inFlight = useRef(false);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    return () => controller.current?.abort();
  }, []);
  useEffect(() => {
    if (!followLatest.current || !log.current) return;
    if (messages.length === 1) { log.current.scrollTop = 0; return; }
    const target = failure ? log.current.scrollHeight : latest.current ? latest.current.getBoundingClientRect().top - log.current.getBoundingClientRect().top + log.current.scrollTop - 16 : log.current.scrollHeight;
    log.current.scrollTop = Math.max(0, target);
  }, [messages, busy, failure]);
  useEffect(() => {
    if (!input.current) return;
    input.current.style.height = 'auto';
    input.current.style.height = `${Math.min(Math.max(input.current.scrollHeight, 48), 144)}px`;
  }, [draft]);

  function scrollToBottom() {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
    followLatest.current = true; setShowJump(false);
  }
  async function send(text, selection = null, retry = false) {
    const message = text.trim();
    if (!message || message.length > 500 || inFlight.current || (!retry && failure)) return;
    if (messages.length >= MAX_MESSAGES && !retry) return;
    inFlight.current = true;
    followLatest.current = true; setShowJump(false);
    setBusy(true); setFailure(null);
    // Keep room for the answer instead of reopening the phone keyboard on completion.
    if (compactScreen()) input.current?.blur();
    if (!retry) { setMessages(previous => [...previous, { role: 'user', text: message }]); setDraft(''); }
    const active = new AbortController();
    const history = retry ? failure.history : messages.slice(1).slice(-6).map(item => ({ role: item.role, content: item.text.slice(0, 2000) }));
    controller.current = active;
    try {
      const { response, data } = await chatRequest(message, { csrfToken, context, selection, history, signal: active.signal });
      if (active.signal.aborted) return;
      if (response.status === 401) { onSignedOut(SESSION_EXPIRED); return; }
      if (!response.ok) throw new Error(response.status === 403 ? 'Обновите страницу и повторите запрос.' : (data.detail || 'Не удалось получить ответ.'));
      if (typeof data.reply !== 'string' || !Array.isArray(data.results) || !['answered', 'clarification', 'not_found'].includes(data.status)) throw new Error('Не удалось прочитать ответ помощника.');
      setContext(data.context);
      setMessages(previous => [...previous, { role: 'assistant', text: data.reply, results: data.results, sources: data.sources || [], language: data.language, status: data.status,
        navigationTargets: Array.isArray(data.navigation_targets) ? data.navigation_targets : [] }]);
    } catch (error) {
      if (!active.signal.aborted) setFailure({ message, selection, history, detail: ['TypeError', 'SyntaxError', 'TimeoutError'].includes(error.name)
        ? 'Не удалось связаться с помощником. Проверьте подключение и повторите запрос.' : error.message });
    } finally {
      if (!active.signal.aborted) { inFlight.current = false; setBusy(false); }
    }
  }
  function reset() {
    if (inFlight.current) return;
    followLatest.current = true; setShowJump(false);
    setMessages([welcome]); setContext(null); setFailure(null); setDraft('');
    input.current?.focus({ preventScroll: true });
  }
  function editQuestion() {
    setDraft(failure.message); setFailure(null);
    setMessages(previous => previous.at(-1)?.role === 'user' ? previous.slice(0, -1) : previous);
    input.current?.focus({ preventScroll: true });
  }
  const limited = messages.length >= MAX_MESSAGES;
  const current = messages.at(-1);
  const followups = current?.status !== 'clarification' && current?.results?.length === 1
    ? (current.results[0].type === 'service' || current.results[0].is_service ? ['Где это?', 'Какие часы работы?', 'Как связаться?']
      : current.results[0].type === 'person' ? ['А какой этаж?', 'Есть опубликованные контакты?', 'Построй маршрут туда'] : ['А какой этаж?', 'А какой вход?']) : [];

  return <section className="panel home-panel chat-panel" lang="ru" aria-labelledby="chat-title">
    <header className="chat-heading"><div className="chat-heading-identity"><span className="chat-heading-icon" aria-hidden="true"><AppIcon name="chat" /></span><div>
      <h1 id="chat-title" ref={heading} tabIndex="-1">Помощник SDU</h1><p>Кампус, преподаватели и сервисы</p></div></div>
      <button className="chat-reset" type="button" aria-label="Новый диалог" onClick={reset} disabled={busy || messages.length === 1}><AppIcon name="compose" /><span>Новый диалог</span></button>
    </header>
    <div className="chat-conversation">
      <div className="chat-log" ref={log} role="log" aria-label="Диалог с помощником" aria-live="polite" aria-relevant="additions text" tabIndex="0" onScroll={() => {
        const nearEnd = log.current.scrollHeight - log.current.scrollTop - log.current.clientHeight < 80;
        followLatest.current = nearEnd; setShowJump(!nearEnd && messages.length > 1);
      }}>
        {messages.length === 1 ? <div className="chat-welcome"><span className="chat-welcome-icon" aria-hidden="true"><AppIcon name="chat" /></span>
          <p className="chat-welcome-label">Ваш помощник на кампусе</p><h2>Чем помочь?</h2><p>{welcome.text}</p>
          <div className="chat-suggestions chat-examples" aria-label="Примеры вопросов">{EXAMPLES.filter(example => example.icon !== 'directory' || canViewDirectory).map(example => <button key={example.question} type="button" onClick={() => send(example.question)}>
            <AppIcon name={example.icon} /><span><strong>{example.title}</strong><small>{example.detail}</small></span><AppIcon name="arrow" />
          </button>)}</div>
        </div> : messages.slice(1).map((message, index) => <Message key={index} message={message} messageRef={index === messages.length - 2 ? latest : undefined}
          busy={busy || limited || Boolean(failure)} onChoose={item => send(resultTitle(item), { type: item.type, id: item.id })} />)}
        {busy && <div className="chat-thinking" role="status"><span className="chat-typing-dots" aria-hidden="true"><i /><i /><i /></span>Ищу информацию…</div>}
        {failure && <div className="chat-error" role="alert"><p>{failure.detail} Ваш вопрос сохранён.</p><div>
          <button type="button" onClick={() => send(failure.message, failure.selection, true)}>Повторить запрос<AppIcon name="refresh" /></button>
          <button type="button" onClick={editQuestion}>Изменить вопрос</button></div></div>}
      </div>
      {showJump && <button className="chat-jump" type="button" onClick={scrollToBottom} aria-label="К последним сообщениям"><AppIcon name="arrow-down" /><span>Вниз</span></button>}
    </div>
    <div className="chat-composer-area">
      {!busy && !failure && !limited && followups.length > 0 && <div className="chat-suggestions chat-followups" aria-label="Продолжить диалог">{followups.map(text => <button type="button" key={text} onClick={() => send(text)}>{text}</button>)}</div>}
      {limited && <p role="status" className="chat-limit">Начните новый диалог, чтобы продолжить.</p>}
      <form className="chat-form" onSubmit={event => { event.preventDefault(); send(draft); }}>
        <label className="sr-only" htmlFor="campus-question">Ваш вопрос</label><div className="chat-compose">
          <textarea id="campus-question" ref={input} value={draft} maxLength={500} rows={1} autoComplete="off" enterKeyHint="enter" placeholder="Задайте вопрос о кампусе…" aria-describedby="chat-hint"
            readOnly={busy || limited || Boolean(failure)} onChange={event => setDraft(event.target.value)} onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && !compactScreen()) { event.preventDefault(); send(draft); }
            }} />
          <button className="chat-send" type="submit" aria-label="Отправить" disabled={busy || limited || Boolean(failure) || !draft.trim()}><AppIcon name="send" /></button>
        </div>
        <div className="chat-composer-meta"><p id="chat-hint" className="chat-hint"><span className="chat-desktop-hint">Enter — отправить · Shift+Enter — новая строка</span><span className="chat-mobile-hint">Қазақша · Русский · English</span></p>
          {draft.length > 400 && <span className="chat-counter" aria-label={`${draft.length} из 500 символов`}>{draft.length}/500</span>}</div>
      </form>
    </div>
  </section>;
}
