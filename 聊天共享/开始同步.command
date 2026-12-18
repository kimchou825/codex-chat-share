#!/bin/bash
set -eu
cd "$(dirname "$0")/../local"
exec node --use-system-ca sync.mjs watch
