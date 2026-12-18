# Codex Chat Share

通过一个链接共享多个 Codex 会话。所有持有完整链接的人都可以查看对话和剩余额度，切换会话或新建会话，请求编辑文件或运行命令。Codex 按目标会话的设置处理请求，需审批的操作仍在分享者的设备上确认。所有人的请求都会消耗分享者的 Codex 用量。

| 入口 | 功能 |
| --- | --- |
| 开始同步 | 同步会话和额度，将网页消息按昵称和原文送入 Codex |
| 复制共享链接 | 复制当前会话的完整链接 |
| 停止共享 | 停止本地同步，删除站点上的会话副本、额度和消息 |

关闭同步窗口或按 Control+C 可以暂停同步。暂停期间，网页保留最后一次同步的记录，仍可接收留言。重新打开同步窗口后会补齐消息。

## 新建和切换会话

网页顶部可在原始会话和其他会话之间切换。点击「新建会话」后，第一条消息会在分享者的 Mac 上创建独立的 Codex 会话，并用这条消息生成列表标题。会话间不继承聊天上下文，但共用同一工作目录、链接权限和分享者额度。持有链接的人可以看到全部共享会话。

网页切换时保留各会话的输入草稿。刷新后回到原先选中的会话。同步程序在 `local/sessions.json` 保存网页会话与本机 Codex 会话的对应关系，重启后可继续追问。请保留此文件并与 `local/private.json` 一起存放在本机。

## 本机试用

使用 Node.js 24、npm 和一份 Codex 会话文件。macOS 用户可以在 `~/.codex/sessions/年/月/日/` 下找到以会话 ID 结尾的 `rollout-*.jsonl`。选择文件前先确认其中的历史消息适合分享。

在仓库根目录运行以下命令，将示例路径换成选中的文件。初始化只生成本地配置，启动同步后才会上传消息。

```bash
node local/init.mjs "/path/to/rollout-SESSION.jsonl"
cd viewer
npm ci
npm run build
```

首次创建本地数据库时，在 `viewer/` 下按顺序运行建表脚本。后续启动只需运行最后一行。

```bash
for file in drizzle/*.sql; do
  node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js \
    d1 execute DB --local --config dist/server/wrangler.json \
    --persist-to .wrangler/state --file "$file" || break
done
npm run dev -- --hostname 127.0.0.1
```

在第二个终端切回仓库根目录，运行 `node local/sync.mjs watch`。看到已同步的消息条数后，在第三个终端运行 `node local/sync.mjs link`，用浏览器打开输出的完整链接。默认地址 `http://127.0.0.1:5173` 仅供本机使用。

macOS 也可以双击 [聊天共享](./聊天共享/) 下的三个脚本。原始会话通过 ChatGPT Mac 应用内置的 `codex queue` 接收消息，需要保持原始会话和同步窗口打开。新会话由同步窗口通过 `codex app-server` 启动和恢复，需人工确认的命令和文件操作会在同步终端提示。请只把共享链接交给信任的人。

默认同步完整的原始会话。只想分享某个时间之后开始的对话轮次时，在 `local/private.json` 里设置 `shareAfter`，例如 `"shareAfter": "2026-01-01T00:00:00.000Z"`，然后重启同步。网页访客的消息单独保存，不受这个时间限制。

## 跨设备使用

每个站点对应一组共享会话。将 [viewer](./viewer/) 部署到支持 Cloudflare Workers、D1 和 R2 的 HTTPS 站点。为站点绑定名为 `DB` 的 D1 数据库和名为 `BUCKET` 的 R2 存储桶，按文件名顺序应用 [数据库迁移](./viewer/drizzle/) 中的 SQL。

新建共享时可直接指定站点地址。

```bash
node local/init.mjs "/path/to/rollout-SESSION.jsonl" https://share.example.com
```

将生成的 `viewer/.dev.vars` 中的 `VIEW_TOKEN` 和 `PUBLISH_TOKEN` 配置为站点的同名密钥。若从本机试用切换到独立站点，先暂停同步，将 `local/private.json` 中的 `base` 改为站点根地址，使用同一组站点密钥。站点就绪后再开启同步并复制链接。

## 数据与权限

[本地同步程序](./local/) 提取用户文本、助手进度和最终回复。会话内容用 AES-GCM 加密后存入 R2，网页留言单独加密后存入 D1。网页在浏览器中解密。完整链接的 `#` 后面包含解密密钥，任何持有完整链接的人都能看到该会话已同步的历史和后续内容。

`local/private.json` 和 `viewer/.dev.vars` 由各自的共享实例保管。不要将这些文件提交到 Git 或发送给访客。

| 命令 | 用途 |
| --- | --- |
| `node local/sync.mjs watch` | 启动同步 |
| `node local/sync.mjs link` | 输出共享链接 |
| `node local/sync.mjs verify` | 比较本地会话和站点上的解密结果 |
| `node local/sync.mjs stop` | 停止共享并确认云端副本已删除 |
