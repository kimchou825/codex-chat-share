import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

const cli = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex';

export function quotaWindow(minutes, used, reset) {
  if (!(minutes > 0) || !Number.isFinite(used)) return null;
  const label = minutes === 10080 ? '每周' : minutes === 1440 ? '每日'
    : minutes % 60 === 0 ? minutes/60 + ' 小时' : minutes + ' 分钟';
  return { label, left:Math.max(0, Math.round(100-used)), reset:reset ? reset*1000 : null };
}

export async function accountQuota() {
  const server = spawn(cli,['app-server','--stdio'],{stdio:['pipe','pipe','ignore'],timeout:14000});
  const lines = createInterface({input:server.stdout});
  const send = obj => server.stdin.write(JSON.stringify(obj)+'\n');
  try {
    send({id:1,method:'initialize',params:{clientInfo:{name:'chat-share',title:'聊天共享',version:'1'}}});
    for await (const response of lines) {
      const msg = JSON.parse(response);
      if (msg.error) throw Error('读取额度失败');
      if (msg.id === 1) {
        send({method:'initialized'});
        send({id:2,method:'account/rateLimits/read',params:{excludeResetCreditDetails:true}});
      }
      if (msg.id === 2) {
        const data = msg.result.rateLimitsByLimitId?.codex ?? msg.result.rateLimits;
        const windows = [data.primary,data.secondary].filter(Boolean)
          .map(w=>quotaWindow(w.windowDurationMins,w.usedPercent,w.resetsAt)).filter(Boolean);
        if (!windows.length) break;
        return {updated:Date.now(),windows};
      }
    }
    throw Error('未收到额度数据');
  } finally {
    lines.close();
    server.stdin.end();
    server.kill();
  }
}
