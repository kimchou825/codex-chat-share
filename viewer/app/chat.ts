export type Message = {role: 'user' | 'assistant'; model?:string; effort?:string; context?: {used:number; limit:number}; room?: string; time: string; text: string};
export type Reply = {role: 'reply'; archive?:boolean; room: string; id: number; time: string; text: string; nickname: string; sender: string};
export type Session = {token: string; key: CryptoKey; sender: string};
export type Row = {id:number; time:string; question:boolean; sealed:string};

function decode(text: string) {
  return Uint8Array.from(atob(text), c => c.charCodeAt(0));
}

export async function openLink(): Promise<Session | null> {
  const match = /^#([0-9a-f]{32})\.([a-zA-Z0-9_-]{43})(?:\.[a-zA-Z0-9_-]{43})?$/.exec(location.hash);
  if (!match) return null;
  const bytes = decode(match[2].replace(/-/g, '+').replace(/_/g, '/') + '=');
  const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['decrypt','encrypt']);
  const sender = localStorage.getItem('sender') || crypto.randomUUID();
  localStorage.setItem('sender', sender);
  return {token:match[1], key, sender};
}

function context(question: boolean) {
  return new TextEncoder().encode(question ? 'question' : 'reply');
}

export async function unpack(row: Row, key: CryptoKey): Promise<Reply> {
  const bytes = decode(row.sealed);
  const data = await crypto.subtle.decrypt({name:'AES-GCM', iv:bytes.slice(0,12), additionalData:context(row.question)},key,bytes.slice(12));
  const {text, nickname, sender, archive, room = 'main'} = JSON.parse(new TextDecoder().decode(data));
  if (typeof text !== 'string' || typeof nickname !== 'string' || typeof sender !== 'string') throw Error();
  return {role:'reply', archive:archive === true, room, id:row.id, time:row.time, text, nickname, sender};
}

export async function send(session: Session, text: string, nickname: string, room: string, archive = false): Promise<Reply> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const raw = new TextEncoder().encode(JSON.stringify({text, nickname, room, archive, sender:session.sender}));
  const encrypted = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context(false)},session.key,raw);
  const body = btoa(String.fromCharCode(...iv, ...new Uint8Array(encrypted)));
  const headers = new Headers({'X-Share-Token':session.token});
  const response = await fetch('/replies', {
    method:'POST', headers, body, signal:AbortSignal.timeout(12000)
  });
  if (!response.ok) throw Error();
  return unpack(await response.json(),session.key);
}
