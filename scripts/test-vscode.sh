#!/usr/bin/env bash
# Test the packaged client, production dependencies and server in isolation.
set -euo pipefail
cd "$(dirname "$0")/.."
profile=$(mktemp -d)
trap 'rm -rf "$profile"' EXIT
# Development extensions may bypass Restricted Mode checks. Load the
# packaged extension as a regular user extension and use a separate host
# for the test entry point in this otherwise empty profile.
mkdir -p "$profile/extensions" "$profile/driver"
unzip -q dist/heme-blood.vsix -d "$profile/bundle"
mv "$profile/bundle/extension" "$profile/extensions/ameyanagi.heme-blood"
cat > "$profile/driver/package.json" <<'EOF'
{
  "name": "heme-blood-test-host",
  "publisher": "ameyanagi",
  "version": "0.0.0",
  "engines": { "vscode": "^1.91.0" }
}
EOF
export HEME_BLOOD_FIXTURES="$profile/examples"
unset ELECTRON_RUN_AS_NODE
mkdir -p "$HEME_BLOOD_FIXTURES"
cp examples/*.blood "$HEME_BLOOD_FIXTURES/"
display=()
if [[ -z "${DISPLAY:-}" ]]; then display=(xvfb-run -a); fi
timeout 90s "${display[@]}" "${VSCODE_BIN:-code}" \
  --user-data-dir="$profile/data" --extensions-dir="$profile/extensions" \
  --disable-telemetry --disable-gpu \
  --skip-welcome --skip-release-notes \
  --extensionDevelopmentPath="$profile/driver" \
  --extensionTestsPath="$PWD/editors/vscode/test.cjs" \
  "$HEME_BLOOD_FIXTURES" </dev/null 2>&1 | tee "$profile/test.log"
grep -q 'Heme Blood passed' "$profile/test.log"
