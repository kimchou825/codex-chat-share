'use client';

import {useEffect, useState} from 'react';
import type {Session} from './chat';

type Quota = {
  updated:number;
  windows:{ label:string; left:number; reset:number|null }[];
};

const stamp = new Intl.DateTimeFormat('zh-CN', {
  month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false
});

export function QuotaDisplay({session}: {session:Session}) {
  const {token,key} = session;
  const [quota,setQuota] = useState<Quota | null>(null);
  const [hint,setHint] = useState('读取额度中…');
  useEffect(() => {
    let closed = false;
    let timer: number;
    const headers = {'X-Share-Token':token};
    async function refresh() {
      try {
        const res = await fetch('/quota',{headers,cache:'no-store',signal:AbortSignal.timeout(10000)});
        if (closed) return;
        if (!res.ok || res.status === 204) {
          setQuota(null);
          setHint(res.status === 204 ? '等待额度更新' : '额度不可用');
        } else {
          const body = new Uint8Array(await res.arrayBuffer());
          const data = await crypto.subtle.decrypt({name:'AES-GCM',iv:body.slice(0,12)},key,body.slice(12));
          const next:Quota = JSON.parse(new TextDecoder().decode(data));
          if (closed) return;
          setQuota(next);
        }
      } catch {
        if (closed) return;
        setQuota(null);
        setHint('额度暂不可用');
      }
      timer = window.setTimeout(refresh, 30000);
    }
    refresh();
    return () => {closed = true; clearTimeout(timer);};
  }, [token,key]);

  return <div className="quota" aria-label="Codex 剩余额度">
    {!quota ? hint : <>
      {quota.windows.map(({label,left,reset}) => <div className="period" key={label}>
        <span>Codex · {label}剩余 <b>{reset && reset <= Date.now() ? '待更新' : left+'%'}</b></span>
        {reset && <span>{stamp.format(reset)} 重置</span>}
      </div>)}
      <span className="asof">{stamp.format(quota.updated)} 更新</span>
    </>}
  </div>;
}
