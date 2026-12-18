#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../local"
node sync.mjs link | tr -d '\n' | /usr/bin/pbcopy
echo '共享链接已复制。持有链接的人能查看对话和额度、发送消息、请求文件和命令操作。请只分享给信任的人。'
