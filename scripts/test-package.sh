#!/usr/bin/env bash
# Package with an unrelated local draft present and inspect the actual VSIX.
set -euo pipefail
cd "$(dirname "$0")/.."
draft=$(mktemp --suffix=.blood editors/vscode/unrelated.XXXXXXXX)
trap 'rm -f -- "$draft"' EXIT
printf 'namespace private_draft\n' >"$draft"
scripts/package.sh

# Compare all first-party files. vsce selects the production dependencies.
export LC_ALL=C
unzip -Z1 dist/heme-blood.vsix | grep -v '^extension/node_modules/' | sort | diff -u <(sort <<'FILES'
extension.vsixmanifest
[Content_Types].xml
extension/LICENSE.txt
extension/readme.md
extension/extension.cjs
extension/language-configuration.json
extension/package.json
extension/package.nls.ja.json
extension/package.nls.json
extension/status.cjs
extension/tabs.cjs
extension/.examples/order.blood
extension/.examples/receipt.blood
extension/bin/heme-blood-lsp
extension/syntaxes/LICENSE
extension/syntaxes/blood.tmLanguage.json
FILES
) -
