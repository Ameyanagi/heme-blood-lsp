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
# A terminal launched by VS Code inherits CLI hooks. Keep this test in its
# own profile, and run the Electron executable so Xvfb lives until exit.
unset ELECTRON_RUN_AS_NODE VSCODE_IPC_HOOK_CLI VSCODE_PORTABLE
if ! editor=$(command -v -- "${VSCODE_BIN:-code}"); then
  echo "VS Code not found. Set VSCODE_BIN to the Linux executable or its bin/code launcher." >&2
  exit 1
fi
editor=$(readlink -f -- "$editor")
if [[ "$editor" == */bin/code && -x "${editor%/bin/code}/code" ]]; then
  editor="${editor%/bin/code}/code"
fi
cli=$editor
if [[ -x "$(dirname "$editor")/bin/code" ]]; then cli="$(dirname "$editor")/bin/code"; fi
mkdir -p "$profile/data/User"
cat >"$profile/data/User/settings.json" <<'JSON'
{"chat.disableAIFeatures":true,"extensions.autoUpdate":false,"update.mode":"none","telemetry.telemetryLevel":"off"}
JSON
args=(--user-data-dir="$profile/data" --extensions-dir="$profile/extensions" --disable-telemetry)
timeout 60s "${VSCODE_CLI:-$cli}" "${args[@]}" --install-extension "$PWD/dist/heme-blood.vsix" </dev/null
installed=("$profile"/extensions/ameyanagi.heme-blood-*)
test "${#installed[@]}" -eq 1
test -x "${installed[0]}/bin/heme-blood-lsp"
grep -Fq 'MIT OR Apache-2.0' "${installed[0]}/LICENSE.txt"
cat > "$profile/driver/package.json" <<'EOF'
{
  "name": "heme-blood-test-host",
  "publisher": "ameyanagi",
  "version": "0.0.0",
  "engines": { "vscode": "^1.91.0" }
}
EOF
export HEME_BLOOD_FIXTURES="$profile/examples"
mkdir -p "$HEME_BLOOD_FIXTURES"
cp examples/*.blood "$HEME_BLOOD_FIXTURES/"
display=()
if [[ -z "${DISPLAY:-}" ]]; then display=(xvfb-run -a); fi
timeout 90s "${display[@]}" "$editor" \
  "${args[@]}" --disable-gpu \
  --skip-welcome --skip-release-notes \
  --extensionDevelopmentPath="$profile/driver" \
  --extensionTestsPath="$PWD/editors/vscode/test.cjs" \
  "$HEME_BLOOD_FIXTURES" </dev/null 2>&1 | tee "$profile/test.log"
grep -q 'Heme Blood passed' "$profile/test.log" || {
  echo "VS Code exited without the Blood test result. Check VSCODE_BIN ($editor)." >&2
  exit 1
}
