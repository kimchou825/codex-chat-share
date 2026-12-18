import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { stripVTControlCharacters } from 'node:util';

export async function decodeRow(row, key) {
  const bytes = Buffer.from(row.sealed,'base64');
  const aes = await crypto.subtle.importKey('raw', Buffer.from(key,'base64url'), 'AES-GCM', false, ['decrypt']);
  const data = await crypto.subtle.decrypt({
    name:'AES-GCM',iv:bytes.subarray(0,12),additionalData:Buffer.from(row.question ? 'question' : 'reply')
  },aes,bytes.subarray(12));
  const {nickname,text,sender,archive,room = 'main'} = JSON.parse(Buffer.from(data));
  if (typeof nickname !== 'string' || typeof text !== 'string' || !text.trim()) throw Error('无效留言');
  if (room !== 'main' && (typeof room !== 'string' || !/^[0-9a-f-]{36}$/.test(room))) throw Error('无效会话');
  return {room,sender,archive:archive === true,nickname:stripVTControlCharacters(nickname || '访客'),text:stripVTControlCharacters(text)};
}

export async function receive(base, token, key, marker, conversations) {
  const cursor = existsSync(marker) ? JSON.parse(readFileSync(marker,'utf8')) : 0;
  let after = typeof cursor === 'number' ? cursor : cursor.after;
  const handled = new Set(cursor.handled);
  let blocked = false;
  const res = await fetch(base + '/replies?after=' + after, {
    headers: {'X-Share-Token': token}, redirect:'error', signal:AbortSignal.timeout(10000)
  });
  if (!res.ok) throw Error('收取网页消息失败');
  const rows = await res.json();
  for (const row of rows) {
    if (existsSync(new URL('./stopped', import.meta.url))) return;
    if (!handled.has(row.id)) {
      let message;
      try {
        message = await decodeRow(row,key);
      } catch {
        console.log('有一条网页消息无法解密。');
      }
      if (message) {
        try {
          if (!await conversations.submit(message)) {
            blocked = true;
            continue;
          }
          console.log('\n' + new Date(row.time).toLocaleString() + '  网页消息 · ' + message.nickname);
          console.log(message.text + '\n');
        } catch (error) {
          console.log('转交消息失败，将重试：', error.message);
          blocked = true;
          continue;
        }
      }
    }
    // A busy conversation keeps its place without holding up the others.
    if (blocked) handled.add(row.id);
    else {
      after = row.id;
      handled.delete(row.id);
    }
    writeFileSync(marker, handled.size ? JSON.stringify({after,handled:[...handled]}) : String(after));
  }
}
