#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
scripts/fetch.sh
mkdir -p dist editors/vscode/bin
target=$(node -p 'process.platform + "-" + process.arch')
binary=heme-blood-lsp
if [[ "$target" == win32-* ]]; then binary+=.exe; fi
blood build --frozen --release bloodls.main -o "editors/vscode/bin/$binary"
cd editors/vscode
npm ci --ignore-scripts --no-audit --no-fund
node_modules/.bin/vsce package --target "$target" --skip-license --out ../../dist/heme-blood.vsix
