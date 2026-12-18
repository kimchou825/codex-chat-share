export type Message = {role: 'user' | 'assistant'; time: string; text: string};
export type Reply = {role: 'reply'; id: number; question: boolean; time: string; text: string; nickname: string; sender: string};
export type Session = {invite?: string; token: string; key: CryptoKey; sender: string};
export type Row = {id:number; time:string; question:boolean; sealed:string};

function decode(text: string) {
  return Uint8Array.from(atob(text), c => c.charCodeAt(0));
}

export async function openLink(): Promise<Session | null> {
  const match = /^#([0-9a-f]{32})\.([a-zA-Z0-9_-]{43})(?:\.([a-zA-Z0-9_-]{43}))?$/.exec(location.hash);
  if (!match) return null;
  const bytes = decode(match[2].replace(/-/g, '+').replace(/_/g, '/') + '=');
  const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['decrypt','encrypt']);
  const sender = localStorage.getItem('sender') || crypto.randomUUID();
  localStorage.setItem('sender', sender);
  return {token:match[1], key, sender, invite:match[3]};
}

function context(question: boolean) {
  return new TextEncoder().encode(question ? 'question' : 'reply');
}

export async function unpack(row: Row, key: CryptoKey): Promise<Reply> {
  const bytes = decode(row.sealed);
  const data = await crypto.subtle.decrypt({name:'AES-GCM', iv:bytes.slice(0,12), additionalData:context(row.question)},key,bytes.slice(12));
  const {text, nickname, sender} = JSON.parse(new TextDecoder().decode(data));
  if (typeof text !== 'string' || typeof nickname !== 'string' || typeof sender !== 'string') throw Error();
  return {role:'reply', id:row.id, time:row.time, question:row.question, text, nickname, sender};
}

export async function send(session: Session, text: string, nickname: string): Promise<Reply> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const raw = new TextEncoder().encode(JSON.stringify({text, nickname, sender:session.sender}));
  const encrypted = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context(Boolean(session.invite))},session.key,raw);
  const body = btoa(String.fromCharCode(...iv, ...new Uint8Array(encrypted)));
  const headers = new Headers({'X-Share-Token':session.token});
  if (session.invite) headers.set('X-Invite-Token',session.invite);
  const response = await fetch('/replies', {
    method:'POST', headers, body, signal:AbortSignal.timeout(12000)
  });
  if (response.status === 403 && session.invite) throw Error('invite');
  if (!response.ok) throw Error();
  return unpack(await response.json(),session.key);
}
