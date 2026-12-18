'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Conversations } from './Conversations';
import { MessageBody } from './Message';

import { QuotaDisplay } from './Quota';
import { openLink, send, unpack, type Message, type Reply, type Row, type Session } from './chat';
const day = new Intl.DateTimeFormat('zh-CN', {year:'numeric', month:'long', day:'numeric'});
const clock = new Intl.DateTimeFormat('zh-CN', {hour:'2-digit', minute:'2-digit', hour12:false});

function scrollEnd() {
  window.scrollTo(0, document.documentElement.scrollHeight);
}

function Composer({session, room, model, effort, onSent}: {model?:string; effort?:string; session:Session; room:string; onSent:(reply:Reply) => void}) {
  const [nickname,setName] = useState(() => localStorage.getItem('nickname') || '');
  const [drafts, setDrafts] = useState<Record<string,string>>({});
  const draft = drafts[room] || '';
  const setDraft = (value: string) => setDrafts(prev => ({...prev,[room]:value}));
  const [pending,setPending] = useState(false);
  const [problem,setProblem] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);

  async function submit() {
    if (pending || !draft.trim()) return;
    setPending(true);
    setProblem('');
    try {
      const reply = await send(session, draft.trim(), nickname.trim(), room);
      setDraft('');
      onSent(reply);
    } catch {
      setProblem(room);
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
        <textarea aria-label="消息" ref={input} placeholder="给 Codex 发消息…" rows={1} maxLength={3000}
          readOnly={pending} value={draft} onChange={event => setDraft(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
              event.preventDefault();
              submit();
            }
          }}/>
        <button type="submit" disabled={pending || !draft.trim()}>{pending ? '发送中' : '发送'}</button>
      </div>
      <div className="footer-info">{problem === room ? <div role="alert">发送未确认，消息已保留。请检查连接后重试。</div>
        : <div className="hint">消息对所有人可见。各会话上下文独立，共用分享者的 Codex 额度。</div>}
        <strong>{model || "等待模型信息"}
          {model && <small>推理强度 {effort || '未提供'}</small>}
        </strong>
      </div>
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
  const [active, setActive] = useState('main');
  const current = history.findLast(item => (item.room ?? 'main') === active);
  const context = current?.context;
  const pendingArchive = replies.some(r => r.room === active && r.archive);
  const currentRoom = useRef('main');
  const items = useMemo(() => [...history, ...replies.filter(r => !r.archive)]
    .filter(item => (item.room ?? 'main') === active)
    .sort((a,b) =>
    a.time.localeCompare(b.time) || (a.role === 'reply' && b.role === 'reply' ? a.id - b.id : 0)
  ), [history,replies,active]);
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

  function choose(room: string) {
    if (!session) return;
    sessionStorage.setItem('conversation:' + session.token, room);
    currentRoom.current = room;
    setActive(room);
    setJump('');
    follow.current = true;
  }
  const latest = items.at(-1);
  useEffect(() => {
    if (follow.current) scrollEnd();
    else if (latest) setJump('查看新消息');
  }, [active, items.length, latest?.time]);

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
    let seen = 0;
    let rebuilding = true;
    const knownRooms = new Set<string>();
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
      currentRoom.current = sessionStorage.getItem('conversation:' + token) || 'main';
      setActive(currentRoom.current);
      async function refresh() {
        let wait = 2000;
        try {
          const opts = {cache:'no-store' as const, signal:AbortSignal.timeout(10000)};
          const [res, incoming] = await Promise.all([
            fetch('/messages', {...opts, headers:{'X-Share-Token':token,'X-Revision':revision}}),
            fetch('/replies?after=' + cursor + '&seen=' + seen, {...opts,headers:{'X-Share-Token':token}})
          ]);
          if (closed) return;
          if (res.status === 410 || incoming.status === 410) return unavailable('当前未共享。请在分享者开始同步后刷新页面。');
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
          if (incoming.status === 409) {
            seen = cursor = 0;
            knownRooms.clear();
            rebuilding = true;
            setReplies([]);
            timer = window.setTimeout(refresh, 0);
            return;
          }
          if (!incoming.ok) throw Error();
          const rows: Row[] = await incoming.json();
          if (rows.length) {
            const decoded = await Promise.all(rows.map(row => unpack(row,key).catch(() => null)));
            if (closed) return;
            seen += rows.length;
            for (const r of decoded) if (r) knownRooms.add(r.room);
            append(decoded.filter((r): r is Reply => r !== null));
            cursor = rows[rows.length-1].id;
            if (rows.length === 100) wait = 0;
          }
          if (rebuilding && rows.length < 100) {
            rebuilding = false;
            if (currentRoom.current !== 'main' && !knownRooms.has(currentRoom.current)) {
              currentRoom.current = 'main';
              sessionStorage.removeItem('conversation:' + token);
              setActive('main');
            }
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
      <h1>对话实况</h1><span className="tag">共享聊天</span>
      <span role="status" id="state" className={status === '自动刷新' ? 'live' : 'wait'}>{status}</span>
    </div>
    {session && <QuotaDisplay session={session}/>}
    {session && <Conversations session={session} onSent={reply => append([reply])} active={active} replies={replies} choose={choose}/>}
    {session && <div className="context-usage">
      <span>上下文</span>
      {context ? <>
        <progress aria-label="上下文已用比例" max={context.limit} value={context.used}/>
        <b>{Math.round(context.used / context.limit * 100)}%</b>
        <span>{context.used.toLocaleString('en-US')} / {context.limit.toLocaleString('en-US')} tokens</span>
      </> : <span>等待首次用量统计</span>}
    </div>}
    </header>
    <main>
      {session && !items.length && active !== 'main'
        ? <div className="empty-room"><h2>从新话题开始</h2>
            <p>发送第一条消息后，Codex 会创建独立会话。持有共享链接的人都能看到这段对话。</p></div>
        : note && !items.length && <p id="note">{note}</p>}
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
                {role === 'reply' && <span className="source">网页</span>}
                <time dateTime={time}>{clock.format(date)}</time>
                {role === 'reply' && <CopyText text={text}/>}
              </div>
              <MessageBody text={text}/>
            </article>
          </Fragment>;
        })}
        {active !== 'main' && latest?.role === 'reply' && <p className="pending-answer" role="status">等待 Codex 回复…</p>}
      </section>
    </main>
    {session && pendingArchive && <footer><div className="archive-status" role="status">已请求归档，等待本机同步…</div></footer>}
    {session && !pendingArchive && <Composer model={current?.model} effort={current?.effort} session={session} room={active} onSent={reply => {
      append([reply]);
      if (reply.room !== currentRoom.current) return;
      follow.current = true;
      setJump('');
      scrollEnd();
    }}/>}
    {jump && <button id="latest" onClick={scrollEnd}>{jump}</button>}
  </>;
}
