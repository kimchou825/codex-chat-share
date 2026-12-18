'use client';

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { openLink, send, unpack, type Message, type Reply, type Row, type Session } from './chat';
const day = new Intl.DateTimeFormat('zh-CN', {year:'numeric', month:'long', day:'numeric'});
const clock = new Intl.DateTimeFormat('zh-CN', {hour:'2-digit', minute:'2-digit', hour12:false});

function messageText(text: string) {
  const parts: ReactNode[] = [];
  let start = 0;
  for (const match of text.matchAll(/```[^\n]*\n([\s\S]*?)```|`([^`\n]+)`|\*\*([^\n]+?)\*\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g)) {
    parts.push(text.slice(start, match.index));
    const [token, block, code, bold, label, href] = match;
    if (block !== undefined) parts.push(<pre key={start}>{block.trimEnd()}</pre>);
    else if (code) parts.push(<code key={start}>{code}</code>);
    else if (bold) parts.push(<strong key={start}>{bold}</strong>);
    else parts.push(<a key={start} href={href} target="_blank" rel="noreferrer noopener">{label}</a>);
    start = match.index + token.length;
  }
  parts.push(text.slice(start));
  return parts;
}

function scrollEnd() {
  window.scrollTo(0, document.documentElement.scrollHeight);
}

function Composer({session, onSent}: {session:Session; onSent:(reply:Reply) => void}) {
  const [nickname,setName] = useState(() => localStorage.getItem('nickname') || '');
  const [draft, setDraft] = useState('');
  const [pending,setPending] = useState(false);
  const [problem,setProblem] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);

  async function submit() {
    if (pending || !draft.trim()) return;
    setPending(true);
    setProblem('');
    try {
      const reply = await send(session, draft.trim(), nickname.trim());
      setDraft('');
      onSent(reply);
    } catch (error) {
      setProblem(error instanceof Error && error.message === 'invite'
        ? '邀请链接已失效，请向分享者索取新链接。' : '发送未确认，消息已保留。请检查连接后重试。');
    } finally {
      setPending(false);
      input.current?.focus();
    }
  }
  return <footer>
    <form onSubmit={event => {event.preventDefault(); submit();}}>
      <div className="compose">
        <input aria-label="昵称" placeholder="昵称" title="昵称（选填）" maxLength={16} value={nickname}
          onChange={event => {setName(event.target.value); localStorage.setItem('nickname',event.target.value);}}/>
        <textarea aria-label="消息" ref={input} placeholder={session.invite ? "向 Codex 提问…" : "写一条消息…"} rows={2} maxLength={3000}
          readOnly={pending} value={draft} onChange={event => setDraft(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
              event.preventDefault();
              submit();
            }
          }}/>
        <button type="submit" disabled={pending || !draft.trim()}>{pending ? '发送中' : session.invite ? '提问' : '发送'}</button>
      </div>
      {problem ? <div role="alert">{problem}</div>
        : <div className="hint">{session.invite
          ? '所有查看者可见。分享者打开同步窗口和会话后，Codex 会自动回复。'
          : '所有查看者可见。普通留言不会触发 Codex 回复。'}</div>}
    </form>
  </footer>;
}

function CopyText({text}:{text:string}) {
  const [label, setLabel] = useState('复制');
  return <button className="copy" onClick={async () => {
    try { await navigator.clipboard.writeText(text); setLabel('已复制'); }
    catch { setLabel('请手动复制'); }
    setTimeout(() => setLabel('复制'), 1800);
  }}>{label}</button>;
}

export default function Home() {
  const [session, setSession] = useState<Session | null>(null);
  const [history, setHistory] = useState<Message[]>([]);
  const [replies, setReplies] = useState<Reply[]>([]);
  const items = useMemo(() => [...history, ...replies].sort((a,b) =>
    a.time.localeCompare(b.time) || (a.role === 'reply' && b.role === 'reply' ? a.id - b.id : 0)
  ), [history,replies]);
  function append(incoming: Reply[]) {
    if (!incoming.length) return;
    setReplies(old => {
      const known = new Set(old.map(item => item.id));
      const added = incoming.filter(item => !known.has(item.id));
      return added.length ? [...old,...added] : old;
    });
  }
  const [status, setStatus] = useState('连接中');
  const [note, setNote] = useState('正在读取对话…');
  const [jump, setJump] = useState('');
  const follow = useRef(true);

  useEffect(() => {
    if (items.length && follow.current) scrollEnd();
    else if (items.length) setJump('查看新消息');
  }, [items]);

  useEffect(() => {
    const onScroll = () => {
      follow.current = document.documentElement.scrollHeight - scrollY - innerHeight < 90;
      setJump(prev => follow.current ? '' : prev || '回到最新');
    };
    const onHash = () => location.reload();
    addEventListener('scroll', onScroll, {passive:true});
    addEventListener('hashchange', onHash);

    let timer: number;
    let closed = false;
    let revision = '';
    let cursor = 0;
    function unavailable(reason: string) {
      setStatus('无法查看');
      setNote(reason);
      setSession(null);
      setHistory([]);
      setReplies([]);
      setJump('');
    }

    async function subscribe() {
      const connection = await openLink();
      if (!connection) return unavailable('请打开分享者发来的完整链接，包含 # 后面的部分。');
      const {key, token} = connection;
      async function refresh() {
        let wait = 2000;
        try {
          const opts = {cache:'no-store' as const, signal:AbortSignal.timeout(10000)};
          const [res, incoming] = await Promise.all([
            fetch('/messages', {...opts, headers:{'X-Share-Token':token,'X-Revision':revision}}),
            fetch('/replies?after=' + cursor, {...opts,headers:{'X-Share-Token':token}})
          ]);
          if (closed) return;
          if (res.status === 410 || incoming.status === 410) return unavailable('分享者已停止共享。');
          if (res.status === 403 || incoming.status === 403) return unavailable('链接已失效，请向分享者获取完整链接。');
          if (!res.ok) throw Error();
          if (res.status !== 204) {
            const body = new Uint8Array(await res.arrayBuffer());
            const plain = await crypto.subtle.decrypt({name:'AES-GCM',iv:body.slice(0,12)},key,body.slice(12));
            if (closed) return;
            const messages: Message[] = JSON.parse(new TextDecoder().decode(plain));
            setHistory(messages);
            setSession(connection);
            setNote(messages.length ? '' : '等待第一条消息');
            revision = res.headers.get('X-Revision') || '';
          }
          if (!incoming.ok) throw Error();
          const rows: Row[] = await incoming.json();
          if (rows.length) {
            const decoded = await Promise.all(rows.map(row => unpack(row,key).catch(() => null)));
            if (closed) return;
            append(decoded.filter((r): r is Reply => r !== null));
            cursor = rows[rows.length-1].id;
            if (rows.length === 100) wait = 0;
          }
          setStatus('自动刷新');
        } catch (e) {
          if (closed) return;
          if (e instanceof DOMException && e.name === 'OperationError') {
            return unavailable('密钥无效，请检查分享链接是否完整。');
          }
          setStatus('正在重连');
          if (!revision) setNote('暂时无法连接，正在自动重试。');
        }
        timer = window.setTimeout(refresh, wait);
      }
      if (!closed) await refresh();
    }
    subscribe().catch(() => unavailable('无法解密，请使用支持网页加密的浏览器。'));
    return () => {
      closed = true;
      clearTimeout(timer);
      removeEventListener('scroll', onScroll);
      removeEventListener('hashchange', onHash);
    };
  }, []);

  return <>
    <header><div className="bar">
      <svg className="logo" aria-hidden="true" width="29" height="29" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><path d="M10 4h12a7 7 0 0 1 7 7v7a7 7 0 0 1-7 7H13l-7 4v-5a7 7 0 0 1-3-6v-7a7 7 0 0 1 7-7Z"/><path d="M10 14v2m4-6v10m4-8v6m4-4v2"/></svg>
      <h1>对话实况</h1><span className="tag">{session?.invite ? '邀请提问' : '共享聊天'}</span>
      <span role="status" id="state" className={status === '自动刷新' ? 'live' : 'wait'}>{status}</span>
    </div></header>
    <main>
      {note && !items.length && <p id="note">{note}</p>}
      <section aria-label="聊天记录">
        {items.map((item, i) => {
          const {role,time,text} = item;
          const mine = item.role === 'reply' && item.sender === session?.sender;
          const label = item.role === 'reply'
            ? (item.nickname || (mine ? '我' : '访客')) + (mine && item.nickname ? '（我）' : '')
            : role === 'user' ? '提问者' : 'Codex';
          const date = new Date(time);
          const dateLabel = day.format(date);
          return <Fragment key={item.role === 'reply' ? 'reply-' + item.id : time+i}>
            {(!i || day.format(new Date(items[i-1].time)) !== dateLabel) && <div className="day">{dateLabel}</div>}
            <article className={mine ? 'reply mine' : role}>
              <div className="meta">
                <b>{label}</b>
                {role === 'reply' && <span className="source">{item.question ? '提问 #' + item.id : '网页'}</span>}
                <time dateTime={time}>{clock.format(date)}</time>
                {role === 'reply' && <CopyText text={text}/>}
              </div>
              <div className="message">{role === 'reply' ? text : messageText(text)}</div>
            </article>
          </Fragment>;
        })}
      </section>
    </main>
    {session && <Composer session={session} onSent={reply => {
      follow.current = true;
      setJump('');
      append([reply]);
      scrollEnd();
    }}/>}
    {jump && <button id="latest" onClick={scrollEnd}>{jump}</button>}
  </>;
}
