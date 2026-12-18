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
function startTurn(options, saved, message, finished) {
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
      send(saved
        ? {id:2,method:'thread/resume',params:{...options,threadId:saved.thread,excludeTurns:true}}
        : {id:2,method:'thread/start',params:options});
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

  async submit({room, nickname, text}) {
    const message = `【网页 · ${nickname}】\n${text}`;
    if (room === 'main') {
      execFileSync(cli, ['queue','--thread',thread,'--message',message], {stdio:'pipe',timeout:20000});
      return true;
    }
    if (this.#busy.has(room)) return false;
    this.#busy.add(room);
    try {
      const entry = await startTurn(this.#main.options, this.#saved.get(room), message, () => this.#busy.delete(room));
      this.#saved.set(room,entry);
      writeFileSync(index,JSON.stringify([...this.#saved]),{mode:0o600});
      return true;
    } catch (error) {
      this.#busy.delete(room);
      throw error;
    }
  }
}
