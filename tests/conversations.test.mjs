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
