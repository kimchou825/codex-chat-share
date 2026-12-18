import { randomBytes } from 'node:crypto';
import { createReadStream, existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';

const [session, site = 'http://127.0.0.1:5173'] = process.argv.slice(2);
if (!session) throw Error('用法：node local/init.mjs <会话 JSONL 文件> [站点地址]');
const base = new URL(site).origin;
const file = resolve(session);
const input = createReadStream(file, {encoding:'utf8'});
const lines = createInterface({input, crlfDelay: Infinity});
let thread;
for await (const line of lines) {
  const row = JSON.parse(line);
  if (row.type === 'session_meta') thread = row.payload.id;
  break;
}
input.destroy();
if (!thread) throw Error('文件首行缺少 Codex 会话标识');

const read = randomBytes(16).toString('hex');
const write = randomBytes(32).toString('base64url');
const key = randomBytes(32).toString('base64url');
const invite = randomBytes(32).toString('base64url');
const files = [
  ['private.json', JSON.stringify({base, file, thread, read, write, key}, null, 2)],
  ['invite', invite],
  ['../viewer/.dev.vars', 'VIEW_TOKEN=' + read + '\nPUBLISH_TOKEN=' + write + '\nINVITE_TOKEN=' + invite + '\n']
];
for (const [name] of files) {
  if (existsSync(new URL(name, import.meta.url))) throw Error(name + ' 已存在，请使用独立目录初始化新的共享。');
}
for (const [name, value] of files) {
  writeFileSync(new URL(name, import.meta.url), value, {flag:'wx', mode:0o600});
}
console.log('已生成本地配置。共享站点：' + base);
