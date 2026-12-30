#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
scripts/fetch.sh
# A dot directory keeps bundled copies out of the package's source tree.
mkdir -p dist editors/vscode/bin editors/vscode/.examples
cp examples/receipt.blood examples/order.blood editors/vscode/.examples/
target=$(node -p 'process.platform + "-" + process.arch')
binary=heme-blood-lsp
if [[ "$target" == win32-* ]]; then binary+=.exe; fi
blood build --frozen --release bloodls.main -o "editors/vscode/bin/$binary"
# VS Code exposes this text in the extension details. Keep the two
# original-code licenses distinct from upstream notices.
license_file="$PWD/editors/vscode/LICENSE.txt"
if [[ -e "$license_file" ]]; then
  echo "A generated license file is already present" >&2
  exit 1
fi
trap 'rm -f "$license_file"' EXIT
{
  printf '%s\n\n' "SPDX-License-Identifier: MIT OR Apache-2.0" \
    "Original code is available under either of the following licenses, at your option."
  cat LICENSE-MIT LICENSE-APACHE
  printf '\n\n'
  cat THIRD-PARTY-NOTICES.md
} > "$license_file"
cd editors/vscode
npm ci --ignore-scripts --no-audit --no-fund
node_modules/.bin/vsce package --target "$target" --out ../../dist/heme-blood.vsix
