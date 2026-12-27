#!/bin/zsh
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null; then
  echo '请先在 https://nodejs.org/ 安装 Node.js 24 或更高版本。'
  read -k 1
  exit 1
fi
node scripts/launch.mjs
