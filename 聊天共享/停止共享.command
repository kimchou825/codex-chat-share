#!/bin/bash
set -eu
cd "$(dirname "$0")/../local"
if ! node --use-system-ca sync.mjs stop; then
  echo '本机已停止同步。云端副本尚未确认删除，请联网后再次运行此文件。'
  exit 1
fi
