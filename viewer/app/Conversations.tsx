'use client';

import { useMemo, useState } from 'react';
import type { Reply } from './chat';

export function Conversations({ active, replies, choose }: {
  active: string;
  replies: Reply[];
  choose: (id: string) => void;
}) {
  const titles = useMemo(() => {
    const rooms = new Map([['main', '原始会话']]);
    for (const {room, text, nickname} of replies) {
      if (rooms.has(room)) continue;
      const first = Array.from(text.replace(/\s+/g, ' ').trim());
      const title = first.slice(0, 28).join('') + (first.length > 28 ? '…' : '');
      rooms.set(room, nickname ? nickname + ' · ' + title : title);
    }
    return rooms;
  }, [replies]);
  const [draftRoom,setDraftRoom] = useState<string>();
  const blank = !titles.has(active);
  const draft = blank ? active : draftRoom && !titles.has(draftRoom) ? draftRoom : undefined;
  function select(id: string) {
    if (blank) setDraftRoom(active);
    choose(id);
  }
  return <nav className="conversations" aria-label="会话管理">
    <label>
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 5h16v12H9l-5 4zM8 9h8m-8 4h5"/></svg>
      <select aria-label="切换会话" value={active} onChange={e => select(e.target.value)}>
        {draft && <option value={draft}>新会话</option>}
        {[...titles].reverse().map(([id,title]) => <option key={id} value={id}>{title}</option>)}
      </select>
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>
    </label>
    <button type="button" disabled={blank} onClick={() => choose(draft || crypto.randomUUID())}>
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>
      新建会话
    </button>
  </nav>;
}
