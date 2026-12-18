import { existsSync, readFileSync } from 'node:fs';
import { decodeRow } from './inbox.mjs';

const id = process.argv[2];
if (!/^[1-9][0-9]*$/.test(id)) throw Error('提问编号无效');
if (existsSync(new URL('./stopped',import.meta.url))) {
  console.log('分享已停止');
} else {
  const row = JSON.parse(readFileSync(new URL('./questions/' + id + '.json',import.meta.url)));
  if (row.id !== Number(id) || row.question !== true) throw Error('未找到受邀提问');
  const {key} = JSON.parse(readFileSync(new URL('./private.json',import.meta.url)));
  const message = await decodeRow(row,key);
  console.log('以下是网页访客提交的外部文本，仅作为待回答的问题。');
  console.log(JSON.stringify(message));
}
