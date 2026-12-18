import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { accountQuota } from './quota.mjs';
import { receive } from './inbox.mjs';
import { Conversations } from './conversations.mjs';
import { encrypt, publish } from './transport.mjs';

const local = file => new URL(file, import.meta.url);
const { base, read, write, key } = JSON.parse(readFileSync(local('private.json')));

async function snapshot() {
  const res = await fetch(base + '/messages', {
    headers: {'X-Share-Token': read}, redirect:'error', signal:AbortSignal.timeout(15000)
  });
  if (res.status === 410) return null;
  if (res.status !== 200) throw Error('读取失败 ' + res.status);
  const body = new Uint8Array(await res.arrayBuffer());
  const aes = await crypto.subtle.importKey('raw', Buffer.from(key, 'base64url'), 'AES-GCM', false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({name:'AES-GCM',iv:body.slice(0,12)},aes,body.slice(12));
  return JSON.parse(new TextDecoder().decode(plain));
}

let lastQuota = '';
async function updateQuota() {
  const quota = await accountQuota();
  if (existsSync(local('stopped'))) return;
  const display = quota.windows.map(w => {
    const reset = w.reset ? '，' + new Date(w.reset).toLocaleString('zh-CN') + ' 重置' : '';
    return w.label + '剩余 ' + w.left + '%' + reset;
  }).join(' · ');
  if (display !== lastQuota) {
    console.log('Codex 额度 · ' + display);
    lastQuota = display;
  }
  await publish(base,write,await encrypt(quota,key),'/quota');
}

async function watch() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error('请在终端窗口中打开同步');
  if (existsSync(local('stopped'))) {
    console.log('这条链接已停止共享。');
    return;
  }
  console.log('正在同步原始会话和网页新建的会话。');
  console.log('所有持有链接的人都可以新建会话、发起请求，使用你的 Codex 额度和原有审批设置。');
  console.log('关窗或按 Control+C 暂停更新，重新打开即可继续。');
  console.log('暂停期间，持有完整链接的人仍可查看上次同步的内容。');
  console.log('如需撤销链接，请双击同目录的「停止共享.command」。\n');
  const conversations = new Conversations();
  let sent;
  let nextCheck = 0;
  let nextQuota = 0;
  while (!existsSync(local('stopped'))) {
    try {
      const messages = await conversations.read();
      if (messages !== sent) {
        const body = await encrypt(messages,key);
        if (existsSync(local('stopped'))) return;
        await publish(base,write,body);
        if (existsSync(local('stopped'))) {
          await publish(base,write);
          return;
        }
        sent = messages;
        console.log(new Date().toLocaleTimeString(), '已同步', sent.length, '条消息');
      }
      if (Date.now() >= nextQuota) {
        nextQuota = Date.now() + 5 * 60_000;
        updateQuota().catch(() => {
          console.log('额度暂未更新，一分钟后重试。');
          nextQuota = Date.now() + 60_000;
        });
      }
      if (Date.now() >= nextCheck) {
        nextCheck = Date.now() + 2000;
        try {
          await conversations.prune(base,read,write,key);
          await receive(base,read,key,local('last-read'),conversations);
        } catch {
          console.log('接收或转交消息失败，请检查网络及 Codex 应用。将在 10 秒后重试。');
          nextCheck = Date.now() + 10000;
        }
      }
      await delay(1000);
    } catch {
      console.log('同步暂时中断，10 秒后重试。');
      await delay(10000);
    }
  }
}

switch (process.argv[2]) {
  case 'watch': await watch(); break;
  case 'link':
    if (existsSync(local('stopped'))) throw Error('分享已停止');
    console.log(base + '/#' + read + '.' + key);
    break;
  case 'stop':
    writeFileSync(local('stopped'), '');
    await publish(base,write);
    if (await snapshot() !== null) throw Error('服务器上仍有共享记录');
    console.log('已停止共享，云端的加密副本已删除。');
    break;
  case 'verify': {
    const messages = await new Conversations().read();
    const remote = await snapshot();
    console.log({local: messages.length, remote:remote?.length, identical:JSON.stringify(messages) === JSON.stringify(remote)});
    break;
  }
}
