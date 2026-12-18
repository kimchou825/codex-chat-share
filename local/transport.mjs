import { randomBytes } from 'node:crypto';

export async function encrypt(messages, key) {
  const iv = randomBytes(12);
  const aes = await crypto.subtle.importKey('raw', Buffer.from(key, 'base64url'), 'AES-GCM', false, ['encrypt']);
  const bytes = Buffer.from(JSON.stringify(messages));
  const cipher = await crypto.subtle.encrypt({name:'AES-GCM',iv},aes,bytes);
  return Buffer.concat([iv, Buffer.from(cipher)]);
}

export async function publish(url, token, body, route = '/messages') {
  const response = await fetch(new URL(route, url), {
    method: body ? 'PUT' : 'DELETE',
    headers: {'X-Share-Token':token, 'Content-Type':'application/octet-stream'},
    body, redirect:'error', signal:AbortSignal.timeout(20000)
  });
  if (response.status !== 204) throw Error('服务返回 ' + response.status);
}
