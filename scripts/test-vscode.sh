#!/usr/bin/env bash
# Test the packaged client, production dependencies and server in isolation.
set -euo pipefail
cd "$(dirname "$0")/.."
profile=$(mktemp -d)
trap 'rm -rf "$profile"' EXIT
unzip -q dist/heme-blood.vsix -d "$profile/bundle"
export HEME_BLOOD_FIXTURES="$profile/examples"
mkdir -p "$HEME_BLOOD_FIXTURES"
cp examples/*.blood "$HEME_BLOOD_FIXTURES/"
display=()
if [[ -z "${DISPLAY:-}" ]]; then display=(xvfb-run -a); fi
timeout 90s "${display[@]}" "${VSCODE_BIN:-code}" \
  --user-data-dir="$profile/data" --extensions-dir="$profile/extensions" \
  --disable-extensions --disable-telemetry --disable-gpu --disable-workspace-trust \
  --skip-welcome --skip-release-notes \
  --extensionDevelopmentPath="$profile/bundle/extension" \
  --extensionTestsPath="$PWD/editors/vscode/test.cjs" 2>&1 | tee "$profile/test.log"
grep -q 'Heme Blood passed' "$profile/test.log"
