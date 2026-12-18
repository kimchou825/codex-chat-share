import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { receive } from '../local/inbox.mjs';

test('a busy session waits while another proceeds, without replay after restart', async t => {
  const dir = mkdtempSync(join(tmpdir(),'chat-share-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const marker = join(dir,'last-read');
  const key = randomBytes(32);
  const aes = await crypto.subtle.importKey('raw',key,'AES-GCM',false,['encrypt']);
  const a = randomUUID(), b = randomUUID();
  const rows = [];
  for (const [id,room] of [[1,undefined],[2,a],[3,a],[4,b]]) {
    const iv = randomBytes(12);
    const text = JSON.stringify({nickname:'test',room,text:String(id)});
    const cipher = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:Buffer.from('reply')},aes,Buffer.from(text));
    rows.push({id,time:new Date().toISOString(),sealed:Buffer.concat([iv,Buffer.from(cipher)]).toString('base64')});
  }
  t.mock.method(globalThis,'fetch',async url => {
    const after = Number(new URL(url).searchParams.get('after'));
    return Response.json(rows.filter(r=>r.id>after));
  });
  const accepted = [];
  let busy = true;
  const poll = () => receive('https://example.test','test',key.toString('base64url'),marker,{
    async submit({room,text}) {
      if (busy && text==='3') return false;
      accepted.push([room,text]);
      return true;
    }
  });
  await poll();
  assert.deepEqual(accepted,[['main','1'],[a,'2'],[b,'4']]);
  busy = false;
  await poll();
  await poll();
  assert.deepEqual(accepted,[['main','1'],[a,'2'],[b,'4'],[a,'3']]);
  assert.equal(readFileSync(marker,'utf8'),'4');
});

test('archive waits for completion and only targets the creator’s shared thread', async t => {
  const dir = mkdtempSync(join(tmpdir(),'share-archive-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const {writeFileSync,copyFileSync} = await import('node:fs');
  for (const name of ['messages.mjs','inbox.mjs']) {
    copyFileSync(new URL('../local/'+name,import.meta.url),join(dir,name));
  }
  writeFileSync(join(dir,'private.json'),'{}');
  const source = readFileSync(new URL('../local/conversations.mjs',import.meta.url),'utf8');
  const cli = join(dir,'cli');
  writeFileSync(join(dir,'conversations.mjs'),source.replace(/const cli = .*;/, 'const cli = '+JSON.stringify(cli)+';'));
  writeFileSync(cli,`#!/usr/bin/env node
const lines = require('node:readline').createInterface({input:process.stdin});
lines.on('line', line => {
  const {method,params,id} = JSON.parse(line);
  if (method === 'initialized') return;
  if (method === 'thread/archive') {
    require('node:fs').appendFileSync(__dirname+'/archived', params.threadId);
  }
  console.log(JSON.stringify({id,result:{thread:{id:'child',path:'child.jsonl'}}}));
  if (method === 'turn/start') setTimeout(() => console.log(JSON.stringify({method:'turn/completed',params:{turn:{status:'completed'}}})),150);
});
`,{mode:0o700});
  const {Conversations} = await import(join(dir,'conversations.mjs'));
  const conversations = new Conversations();
  const request = {room:randomUUID(),sender:randomUUID(),archive:true};
  await conversations.submit({...request,archive:false,text:'hello'});
  assert.equal(await conversations.submit(request),false);
  await conversations.submit({...request,room:'main'});
  const restarted = new Conversations();
  await restarted.submit({...request,sender:randomUUID()});
  await restarted.submit(request);
  assert.equal(readFileSync(join(dir,'archived'),'utf8'),'child');
});

test('reasoning effort updates independently of the model and message text', async t => {
  const dir = mkdtempSync(join(tmpdir(),'share-effort-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const {writeFileSync,copyFileSync,appendFileSync} = await import('node:fs');
  copyFileSync(new URL('../local/messages.mjs',import.meta.url),join(dir,'messages.mjs'));
  writeFileSync(join(dir,'private.json'),'{}');
  const {Thread} = await import(join(dir,'messages.mjs'));
  const file = join(dir,'thread.jsonl');
  const thread = randomUUID();
  const reader = new Thread({thread,file,room:randomUUID()});
  const add = (type,payload) => appendFileSync(file,JSON.stringify({type,payload})+'\n');
  add('session_meta',{id:thread});
  add('turn_context',{model:'test',effort:'medium'});
  add('event_msg',{type:'item_completed',item:{type:'UserMessage',content:[{type:'text',text:'hello'}]}});
  const before = await reader.read();
  assert.equal(before.at(-1).effort,'medium');
  add('turn_context',{model:'test',effort:'xhigh'});
  const after = await reader.read();
  assert.notEqual(before,after);
  assert.equal(after.at(-1).effort,'xhigh');
  add('turn_context',{model:'test'});
  assert.equal((await reader.read()).at(-1).effort,undefined);
});
