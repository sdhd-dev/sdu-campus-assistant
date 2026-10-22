import { useEffect, useRef, useState } from 'react';
import { chatRequest, SESSION_EXPIRED } from './auth.js';
import { searchHash } from './SearchPanel.jsx';
import './chat.css';

const WELCOME = { role: 'assistant', text: 'Помогу найти кабинет и разобраться в FAQ SDU: справки, стипендия, FX, контакты. Задайте вопрос на қазақша, русском или English. В ответах по FAQ покажу источники.' };
const EXAMPLES = ['Где E204?', 'Как получить справку?', 'Шәкіртақыны қалай қалпына келтіруге болады?'];
const MAX_MESSAGES = 100;

function resultTitle(item) {
  return item.name || item.code;
}

function Message({ message, onChoose, busy }) {
  return <div className={`chat-message chat-message-${message.role}`}>
    <span className="chat-speaker">{message.role === 'user' ? 'Вы' : 'Campus Assistant'}</span>
    <p lang={message.language}>{message.text}</p>
    {message.sources?.length > 0 && <div className="chat-sources">
      <strong>Источники SDU</strong>
      <ul>{message.sources.map(source => <li key={source.id}>
        <a href={source.url} target="_blank" rel="noreferrer">{source.title} ↗</a>
        <span>{source.category} · {source.language === 'kk' ? 'KZ' : source.language.toUpperCase()}
          {source.fetched_at && ` · загружено ${new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Almaty' }).format(new Date(source.fetched_at))}`}</span>
      </li>)}</ul>
    </div>}
    {message.results?.length > 1 && <ul className="chat-choices" aria-label="Уточните место">
      {message.results.map(item => <li key={`${item.type}-${item.id}`}>
        <button type="button" disabled={busy} onClick={() => onChoose(item)}>
          {resultTitle(item)}{item.type === 'room' && ` · ${item.code}`}
        </button>
      </li>)}
    </ul>}
    {message.results?.length === 1 && <div className="chat-reference">
      {message.results[0].type !== 'service' &&
        <a href={`#${searchHash(message.results[0].code)}`}>Открыть в поиске →</a>}
      {message.results[0].source?.startsWith('https://') &&
        <a href={message.results[0].source} target="_blank" rel="noreferrer">Источник ↗</a>}
    </div>}
  </div>;
}

export default function ChatPanel({ csrfToken, onSignedOut }) {
  const [messages, setMessages] = useState([WELCOME]);
  const [draft, setDraft] = useState('');
  const [context, setContext] = useState(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(null);
  const controller = useRef(null);
  const heading = useRef(null);
  const input = useRef(null);
  const latest = useRef(null);
  const inFlight = useRef(false);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    return () => controller.current?.abort();
  }, []);
  useEffect(() => {
    latest.current?.scrollIntoView?.({ block: 'nearest' });
  }, [messages, busy, failure]);

  async function send(text, selection = null, retry = false) {
    const message = text.trim();
    if (!message || message.length > 500 || inFlight.current || (!retry && failure)) return;
    if (messages.length >= MAX_MESSAGES && !retry) return;
    inFlight.current = true;
    setBusy(true);
    setFailure(null);
    if (!retry) {
      setMessages(previous => [...previous, { role: 'user', text: message }]);
      setDraft('');
    }
    const active = new AbortController();
    const history = retry ? failure.history : messages.slice(1).slice(-6)
      .map(item => ({ role: item.role, content: item.text.slice(0, 2000) }));
    controller.current = active;
    try {
      const { response, data } = await chatRequest(message, {
        csrfToken, context, selection, history, signal: active.signal,
      });
      if (active.signal.aborted) return;
      if (response.status === 401) { onSignedOut(SESSION_EXPIRED); return; }
      if (!response.ok) throw new Error(response.status === 403
        ? 'Обновите страницу и повторите запрос.' : (data.detail || 'Не удалось получить ответ.'));
      if (typeof data.reply !== 'string' || !Array.isArray(data.results)
        || !['answered', 'clarification', 'not_found'].includes(data.status)) {
        throw new Error('Не удалось прочитать ответ помощника.');
      }
      setContext(data.context);
      setMessages(previous => [...previous, { role: 'assistant', text: data.reply, results: data.results,
        sources: data.sources || [], language: data.language }]);
    } catch (error) {
      if (!active.signal.aborted) setFailure({ message, selection, history,
        detail: ['TypeError', 'SyntaxError', 'TimeoutError'].includes(error.name)
          ? 'Не удалось связаться с помощником. Проверьте подключение и повторите запрос.' : error.message });
    } finally {
      if (!active.signal.aborted) {
        inFlight.current = false;
        setBusy(false);
        input.current?.focus({ preventScroll: true });
      }
    }
  }

  function reset() {
    if (inFlight.current) return;
    setMessages([WELCOME]);
    setContext(null);
    setFailure(null);
    setDraft('');
    input.current?.focus({ preventScroll: true });
  }

  const limited = messages.length >= MAX_MESSAGES;
  const current = messages.at(-1);
  const followups = current?.results?.length === 1
    ? (current.results[0].type === 'service' ? ['Где это?', 'Какие часы работы?', 'Как связаться?']
      : ['А какой этаж?', 'А какой вход?']) : [];

  return <section className="panel home-panel chat-panel" lang="ru" aria-labelledby="chat-title">
    <div className="chat-heading">
      <p className="eyebrow">Campus conversation</p>
      <button className="chat-reset" type="button" onClick={reset} disabled={busy}>Новый диалог</button>
    </div>
    <h1 id="chat-title" ref={heading} tabIndex="-1">Спросите о кампусе</h1>
    <p className="card-description chat-description">Кабинеты, FAQ и контакты SDU — с источниками.</p>
    <div className="chat-log" role="log" aria-label="Диалог с помощником" aria-live="polite"
      aria-relevant="additions text" tabIndex="0">
      {messages.map((message, index) => <Message key={index} message={message}
        busy={busy || limited || Boolean(failure)} onChoose={item => send(resultTitle(item), { type: item.type, id: item.id })} />)}
      {busy && <p className="chat-thinking" role="status">Ищу информацию…</p>}
      <div ref={latest} />
    </div>
    {failure && <div className="chat-error" role="alert">
      <p>{failure.detail} Ваш вопрос сохранён.</p>
      <button className="secondary-button" disabled={busy}
        onClick={() => send(failure.message, failure.selection, true)}>Повторить запрос</button>
    </div>}
    {!busy && !failure && !limited && <div className="chat-suggestions" aria-label="Примеры вопросов">
      {(messages.length === 1 ? EXAMPLES : followups).map(text =>
        <button type="button" key={text} onClick={() => send(text)}>{text}</button>)}
    </div>}
    {limited && <p role="status">Начните новый диалог, чтобы продолжить.</p>}
    <form className="chat-form" onSubmit={event => { event.preventDefault(); send(draft); }}>
      <label htmlFor="campus-question">Ваш вопрос</label>
      <div className="chat-compose">
        <input id="campus-question" ref={input} value={draft} maxLength={500} autoComplete="off"
          placeholder="Например: как найти E204?" aria-describedby="chat-hint"
          readOnly={busy || limited || Boolean(failure)} onChange={event => setDraft(event.target.value)} />
        <button className="submit-button" type="submit"
          disabled={busy || limited || Boolean(failure) || !draft.trim()}>Отправить</button>
      </div>
      <p id="chat-hint" className="chat-hint">Enter — отправить · до 500 символов. История хранится, пока открыт чат.</p>
    </form>
    <div className="panel-footer home-footer"><a className="home-profile-link" href="#home">← На главную</a>
      <a href="#search">Поиск по номеру →</a></div>
  </section>;
}
