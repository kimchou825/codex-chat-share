import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { receive } from './inbox.mjs';
import { Thread } from './messages.mjs';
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

async function watch() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error('请在终端窗口中打开同步');
  if (existsSync(local('stopped'))) {
    console.log('这条链接已停止共享。');
    return;
  }
  console.log('正在同步当前 Codex 会话。网页收到的消息会显示在这里。');
  console.log('受邀提问将按编号排入本条 Codex 会话，普通留言仅显示在这里。');
  console.log('关窗或按 Control+C 暂停更新，重新打开即可继续。');
  console.log('暂停期间，持有完整链接的人仍可查看上次同步的内容。');
  console.log('如需撤销链接，请双击同目录的「停止共享.command」。\n');
  const thread = new Thread();
  let sent;
  let nextCheck = 0;
  while (!existsSync(local('stopped'))) {
    try {
      const messages = await thread.read();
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
      if (Date.now() >= nextCheck) {
        nextCheck = Date.now() + 2000;
        try {
          await receive(base,read,key,local('last-read'));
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
  case 'invite': {
    if (existsSync(local('stopped'))) throw Error('分享已停止');
    const invite = readFileSync(local('invite'),'utf8').trim();
    console.log(base + '/#' + read + '.' + key + '.' + invite);
    break;
  }
  case 'link': console.log(base + '/#' + read + '.' + key); break;
  case 'stop':
    writeFileSync(local('stopped'), '');
    await publish(base,write);
    if (await snapshot() !== null) throw Error('服务器上仍有共享记录');
    console.log('已停止共享，云端的加密副本已删除。');
    break;
  case 'verify': {
    const messages = await new Thread().read();
    const remote = await snapshot();
    console.log({local: messages.length, remote:remote?.length, identical:JSON.stringify(messages) === JSON.stringify(remote)});
    break;
  }
}
