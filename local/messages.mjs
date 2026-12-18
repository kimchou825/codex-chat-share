import { open, stat } from 'node:fs/promises';
import { readFileSync } from 'node:fs';

export const { thread, file, shareAfter = '' } = JSON.parse(readFileSync(new URL('./private.json', import.meta.url)));

export function visibleMessage({ type, payload, timestamp }) {
  if (type !== 'event_msg' || payload.type !== 'item_completed') return;
  const item = payload.item;
  const user = item.type === 'UserMessage';
  if (!user && !(item.type === 'AgentMessage' && ['commentary', 'final_answer'].includes(item.phase))) return;
  let text = item.content.filter(part => part.type === (user ? 'text' : 'Text'))
    .map(part => part.text).join('\n').trim();
  const reply = user && text.match(/^<send_user_message_question_reply>\s*(\[.*\])\s*<\/send_user_message_question_reply>$/s);
  if (reply) {
    text = JSON.parse(reply[1]).map(entry => entry.answer).join('\n');
  }
  if (user && (text.startsWith('【网页 · ') || /^【网页提问 #\d+】只运行 /.test(text))) return;
  if (!user && text.startsWith('>')) {
    text = text.replace(/^>[\s\S]*?\n(?=(?:\*\*)?回复 #\d+(?:\*\*)?\s*\n)/, '');
  }
  if (!user && text.startsWith('::browser-complete{')) return;
  if (text) return { role: user ? 'user' : 'assistant', time: timestamp, text };
}

export class Thread {
  #offset = 0;
  #messages = [];
  #turns = [];
  #identity;
  #shareTurn;
  #context;
  #effort;
  constructor(source = {thread,file,shareAfter}) {
    this.source = source;
    this.#shareTurn = !source.shareAfter;
    this.options = {};
  }

  async read() {
    const {file,thread,room,shareAfter} = this.source;
    const { size, ino } = await stat(file);
    if (ino !== this.#identity || size < this.#offset) {
      this.#offset = 0;
      this.#identity = ino;
      this.#context = undefined;
      this.#shareTurn = !shareAfter;
      this.#messages = [];
      this.#turns = [];
    }
    if (size === this.#offset) return this.#messages;
    const handle = await open(file, 'r');
    try {
      const bytes = Buffer.alloc(size - this.#offset);
      const { bytesRead } = await handle.read(bytes, 0, bytes.length, this.#offset);
      for (let start = 0, end; (end = bytes.indexOf(10, start)) >= 0 && end < bytesRead; start = end + 1) {
        const row = JSON.parse(bytes.toString('utf8', start, end));
        if (this.#offset === 0 && (row.type !== 'session_meta' || row.payload.id !== thread)) {
          throw Error('会话标识不匹配');
        }
        if (!room && row.type === 'session_meta') this.options.cwd = row.payload.cwd;
        if (row.type === 'turn_context') {
          const {model, effort, approval_policy, approvals_reviewer, sandbox_policy} = row.payload;
          if (model !== this.options.model || effort !== this.#effort) {
            this.#effort = effort;
            this.#messages = this.#messages.slice();
          }
          this.options = {cwd:this.options.cwd, model, approvalPolicy:approval_policy,
            approvalsReviewer:approvals_reviewer, sandbox:sandbox_policy?.type};
        }
        if (row.type === 'event_msg' && row.payload.type === 'task_started') {
          this.#shareTurn = !shareAfter || row.timestamp > shareAfter;
          if (this.#shareTurn) this.#turns.push(this.#messages.length);
        }
        if (row.type === 'event_msg' && row.payload.type === 'thread_rolled_back') {
          const removed = this.#turns.splice(-row.payload.num_turns);
          if (removed.length) this.#messages = this.#messages.slice(0, removed[0]);
        }
        if (this.#shareTurn && row.type === 'event_msg' && row.payload.type === 'token_count') {
          const info = row.payload.info;
          const used = info?.last_token_usage?.total_tokens;
          const limit = info?.model_context_window;
          if (Number.isFinite(used) && limit > 0 &&
              (used !== this.#context?.used || limit !== this.#context?.limit)) {
            this.#context = {used,limit};
            this.#messages = this.#messages.slice();
          }
        }
        const msg = this.#shareTurn && visibleMessage(row);
        if (msg) this.#messages = [...this.#messages, room ? {...msg,room} : msg];
        this.#offset += end - start + 1;
      }
      if (this.#messages.length) {
        this.#messages[this.#messages.length-1] = {...this.#messages.at(-1), context:this.#context, model:this.options.model, effort:this.#effort};
      }
      return this.#messages;
    } finally {
      await handle.close();
    }
  }
}
