#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../local"
node sync.mjs link | tr -d '\n' | /usr/bin/pbcopy
echo '普通链接已复制。持有链接的人可以看对话和留言，留言不会触发自动回复。'
