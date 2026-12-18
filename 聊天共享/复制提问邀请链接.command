#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../local"
node sync.mjs invite | tr -d '\n' | /usr/bin/pbcopy
echo '提问邀请链接已复制，请私下转发给朋友。'
echo '保持本条 Codex 聊天和同步窗口打开，受邀提问会触发自动回复并消耗你的用量。'
echo '所有查看者都能看到提问和回答。'
