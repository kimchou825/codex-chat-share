import { basename, join } from 'node:path';
import { homedir } from 'node:os';
import { decodeRow } from './inbox.mjs';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { stripVTControlCharacters } from 'node:util';
import { Thread, thread } from './messages.mjs';

const cli = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex';
const index = new URL('./sessions.json', import.meta.url);
let approval = Promise.resolve();

async function askOwner(params) {
  if (!process.stdin.isTTY) return 'decline';
  const prompt = createInterface({input:process.stdin,output:process.stdout});
  try {
    const action = [params.reason, params.cwd, params.command, params.grantRoot].filter(Boolean).join('\n');
    if (!action) return 'decline';
    const answer = await prompt.question('\n' + stripVTControlCharacters(action) + '\n允许本次操作？[y/N] ');
    return answer.trim().toLowerCase() === 'y' ? 'accept' : 'decline';
  } finally {
    prompt.close();
  }
}

// Keep the server attached until the turn has finished, including any local approvals.
function runRequest(options, saved, message, finished) {
  const server = spawn(cli, ['app-server', '--stdio'], {stdio:['pipe','pipe','ignore']});
  const lines = createInterface({input:server.stdout});
  const {promise,resolve,reject} = Promise.withResolvers();
  const send = data => server.stdin.write(JSON.stringify(data) + '\n');
  const timer = setTimeout(() => fail(Error('启动会话超时')), 45000);
  function fail(error) {
    clearTimeout(timer);
    reject(error);
    server.kill();
  }
  server.on('error', fail);
  server.stdin.on('error', fail);
  server.on('close', () => {
    clearTimeout(timer);
    reject(Error('Codex 连接已关闭'));
    finished();
  });
  let current;
  lines.on('line', line => {
    const {id, method, params, result, error} = JSON.parse(line);
    if (error) return fail(Error(error.message));
    if (method && id != null) {
      if (['item/commandExecution/requestApproval','item/fileChange/requestApproval'].includes(method)) {
        approval = approval.then(() => askOwner(params)).catch(() => 'decline').then(decision => {
          if (server.stdin.writable) send({id,result:{decision}});
        });
      } else {
        send({id,error:{code:-32601,message:'请在本机 Codex 中处理此请求'}});
      }
    } else if (id === 1) {
      send({method:'initialized'});
      if (message === null) {
        send({id:4,method:'thread/archive',params:{threadId:saved.thread}});
        return;
      }
      send(saved
        ? {id:2,method:'thread/resume',params:{...options,threadId:saved.thread,excludeTurns:true}}
        : {id:2,method:'thread/start',params:options});
    } else if (id === 4) {
      clearTimeout(timer);
      resolve();
      server.stdin.end();
    } else if (id === 2) {
      const {id:thread,path:file} = result.thread;
      if (!file) return fail(Error('没有找到会话记录文件'));
      current = {thread,file};
      send({id:3,method:'turn/start',params:{threadId:thread,input:[{type:'text',text:message}]}});
    } else if (id === 3) {
      clearTimeout(timer);
      resolve(current);
    } else if (method === 'turn/completed') {
      if (params.turn.status !== 'completed') console.log('会话中断：',params.turn.error?.message || params.turn.status);
      server.stdin.end();
    }
  });
  send({id:1,method:'initialize',params:{clientInfo:{name:'chat-share',version:'1'}}});
  return promise;
}

export class Conversations {
  #main = new Thread();
  #saved = new Map(existsSync(index) ? JSON.parse(readFileSync(index, 'utf8')) : []);
  #readers = new Map();
  #busy = new Set();
  #snapshot = [];

  async prune(base, read, write, key) {
    const archived = new Set();
    for (const [room, entry] of this.#saved) {
      if (room !== 'main' && !existsSync(entry.file) &&
          existsSync(join(homedir(), '.codex', 'archived_sessions', basename(entry.file)))) {
        archived.add(room);
      }
    }
    if (!archived.size) return;

    // 网页只保存密文，会话归属需要在本机解密后判断。
    let after = 0;
    while (true) {
      const response = await fetch(base + '/replies?after=' + after, {
        headers:{'X-Share-Token':read}, redirect:'error', signal:AbortSignal.timeout(10000)
      });
      if (!response.ok) throw Error('读取网页留言失败');
      const rows = await response.json();
      const ids = [];
      for (const row of rows) {
        const message = await decodeRow(row,key).catch(() => null);
        if (message && archived.has(message.room)) ids.push(row.id);
      }
      if (ids.length) {
        const result = await fetch(base + '/replies', {
          method:'DELETE', headers:{'X-Share-Token':write,'Content-Type':'application/json'},
          body:JSON.stringify(ids), redirect:'error', signal:AbortSignal.timeout(10000)
        });
        if (!result.ok) throw Error('清理归档会话失败');
      }
      if (rows.length < 100) break;
      after = rows.at(-1).id;
    }
    for (const room of archived) {
      this.#saved.delete(room);
      this.#readers.delete(room);
    }
    writeFileSync(index,JSON.stringify([...this.#saved]),{mode:0o600});
  }

  async read() {
    const batches = [await this.#main.read()];
    for (const [room, entry] of this.#saved) {
      if (!existsSync(entry.file)) continue;
      if (!this.#readers.has(room)) this.#readers.set(room, new Thread({...entry,room}));
      batches.push(await this.#readers.get(room).read());
    }
    if (batches.length !== this.#snapshot.length || batches.some((batch,i) => batch !== this.#snapshot[i])) {
      this.#snapshot = batches;
      this.messages = batches.flat();
    }
    return this.messages;
  }

  async submit({room, nickname, text, sender, archive}) {
    const saved = this.#saved.get(room);
    if (archive) {
      if (room === 'main' || !sender || saved?.sender !== sender) return true;
      if (this.#busy.has(room)) return false;
      await runRequest({}, saved, null, () => {});
      return true;
    }
    const message = `【网页 · ${nickname}】\n${text}`;
    if (room === 'main') {
      execFileSync(cli, ['queue','--thread',thread,'--message',message], {stdio:'pipe',timeout:20000});
      return true;
    }
    if (this.#busy.has(room)) return false;
    this.#busy.add(room);
    try {
      const entry = await runRequest(this.#main.options, saved, message, () => this.#busy.delete(room));
      this.#saved.set(room,{...entry,sender:saved?.sender ?? sender});
      writeFileSync(index,JSON.stringify([...this.#saved]),{mode:0o600});
      return true;
    } catch (error) {
      this.#busy.delete(room);
      throw error;
    }
  }
}
