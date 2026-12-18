import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';
import { thread } from './messages.mjs';

const cli = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex';

export async function decodeRow(row, key) {
  const bytes = Buffer.from(row.sealed,'base64');
  const aes = await crypto.subtle.importKey('raw', Buffer.from(key,'base64url'), 'AES-GCM', false, ['decrypt']);
  const data = await crypto.subtle.decrypt({
    name:'AES-GCM',iv:bytes.subarray(0,12),additionalData:Buffer.from(row.question ? 'question' : 'reply')
  },aes,bytes.subarray(12));
  const {nickname,text} = JSON.parse(Buffer.from(data));
  if (typeof nickname !== 'string' || typeof text !== 'string' || !text.trim()) throw Error('无效留言');
  return {nickname:stripVTControlCharacters(nickname || '访客'),text:stripVTControlCharacters(text)};
}

function enqueue({nickname, text}) {
  const message = `【网页 · ${nickname}】\n${text}`;
  execFileSync(cli, ['queue', '--thread', thread, '--message', message], {
    stdio: 'pipe', timeout: 20000
  });
}

export async function receive(base, token, key, marker) {
  const after = existsSync(marker) ? Number(readFileSync(marker, 'utf8')) : 0;
  const res = await fetch(base + '/replies?after=' + after, {
    headers: {'X-Share-Token': token}, redirect:'error', signal:AbortSignal.timeout(10000)
  });
  if (!res.ok) throw Error('收取网页消息失败');
  const rows = await res.json();
  for (const row of rows) {
    if (existsSync(new URL('./stopped', import.meta.url))) return;
    let message;
    try {
      message = await decodeRow(row,key);
    } catch {
      console.log('有一条网页消息无法解密。');
    }
    if (message) {
      console.log('\n' + new Date(row.time).toLocaleString() + '  网页消息 · ' + message.nickname);
      console.log(message.text + '\n');
      enqueue(message);
    }
    writeFileSync(marker, String(row.id));
  }
}
