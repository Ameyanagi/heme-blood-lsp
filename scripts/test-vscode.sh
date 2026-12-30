#!/usr/bin/env bash
# Test the packaged client, production dependencies and server in isolation.
set -euo pipefail
cd "$(dirname "$0")/.."
profile=$(mktemp -d)
cleanup_profile() {
  # Electron helpers may still be finishing a write when their host exits.
  for _ in 1 2 3; do
    if rm -rf -- "$profile" 2>/dev/null; then return; fi
    sleep 0.2
  done
  rm -rf -- "$profile"
}
trap cleanup_profile EXIT
# Development extensions may bypass Restricted Mode checks. Load the
# packaged extension as a regular user extension and use a separate host
# for the test entry point in this otherwise empty profile.
mkdir -p "$profile/driver"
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
cat > "$profile/driver/package.json" <<'EOF'
{
  "name": "heme-blood-test-host",
  "publisher": "ameyanagi",
  "version": "0.0.0",
  "engines": { "vscode": "^1.91.0" },
  "contributes": { "languages": [{ "id": "blood", "aliases": ["Other Blood"] }] }
}
EOF
export HEME_BLOOD_FIXTURES="$profile/examples"
mkdir -p "$HEME_BLOOD_FIXTURES"
cp examples/*.blood "$HEME_BLOOD_FIXTURES/"
cp examples/receipt.blood "$profile/outside.blood"
mkdir -p "$HEME_BLOOD_FIXTURES/.private"
cp examples/receipt.blood "$HEME_BLOOD_FIXTURES/.receipt.blood"
cp examples/receipt.blood "$HEME_BLOOD_FIXTURES/.private/receipt.blood"
mkdir -p "$HEME_BLOOD_FIXTURES/nested/.private" "$profile/external" "$HEME_BLOOD_FIXTURES/project"
cp examples/receipt.blood "$HEME_BLOOD_FIXTURES/nested/.private/receipt.blood"
cp examples/receipt.blood "$HEME_BLOOD_FIXTURES/nested\\.private\\receipt.blood"
cp examples/receipt.blood "$profile/external/receipt.blood"
ln -s "$profile/external" "$HEME_BLOOD_FIXTURES/linked"
ln -s "$profile/outside.blood" "$HEME_BLOOD_FIXTURES/external-link.blood"
ln -s receipt.blood "$HEME_BLOOD_FIXTURES/local-link.blood"
# The command's unsaved pair remains open. Keep the local project distinct
# so duplicate declarations do not mask whether the saved tab was loaded.
for sample in order.blood receipt.blood; do
  sed 's/^namespace bloodls\.example$/namespace saved.project/' "examples/$sample" >"$HEME_BLOOD_FIXTURES/project/$sample"
done
cp -R "$HEME_BLOOD_FIXTURES/project" "$profile/other"
printf '%s\n' '{"folders":[{"path":"examples"},{"path":"other"}]}' >"$profile/both.code-workspace"
printf '%1048577s' '' >"$HEME_BLOOD_FIXTURES/large.blood"
for i in {1..8}; do printf 'namespace spare%s\n' "$i" >"$HEME_BLOOD_FIXTURES/spare$i.blood"; done
printf '%s\n' 'namespace scratch' 'pub fn twice(n: u64) -> u64 { n * 2 }' '[)' >"$HEME_BLOOD_FIXTURES/scratch.txt"
cp -R "$HEME_BLOOD_FIXTURES" "$profile/original"
display=()
if [[ -z "${DISPLAY:-}" ]]; then display=(xvfb-run -a); fi
cat >"$profile/settings.json" <<'JSON'
{"chat.disableAIFeatures":true,"extensions.autoUpdate":"off","update.mode":"none","telemetry.telemetryLevel":"off"}
JSON
for entry in launch tabModes guard resumeDraft resumeExample resumeClosed resumeApi projects command modes files failure; do
  root="$profile/$entry"
  mkdir -p "$root/data/User" "$root/extensions"
  settings="$profile/settings.json"
  if [[ "$entry" == tabModes ]]; then
    settings="$root/settings.json"
    sed 's/}$/,"files.associations":{"receipt.blood":"blood","providers.blood":"plaintext"}}/' \
      "$profile/settings.json" >"$settings"
  fi
  cp "$settings" "$root/data/User/settings.json"
  args=(--user-data-dir="$root/data" --extensions-dir="$root/extensions" --disable-telemetry)
  timeout 60s "${VSCODE_CLI:-$cli}" "${args[@]}" --install-extension "$PWD/dist/heme-blood.vsix" </dev/null
  installed=("$root"/extensions/ameyanagi.heme-blood-*)
  test "${#installed[@]}" -eq 1
  test -x "${installed[0]}/bin/heme-blood-lsp"
  for sample in receipt.blood order.blood; do
    cmp "examples/$sample" "${installed[0]}/.examples/$sample"
  done
  grep -Fq 'MIT OR Apache-2.0' "${installed[0]}/LICENSE.txt"
  # Only the isolated failure scenario lacks its installed server. The
  # resulting startup error must go to Output and leave examples usable.
  if [[ "$entry" == failure ]]; then
    mv "${installed[0]}/bin/heme-blood-lsp" "$root/disabled-server"
  fi
  targets=("$HEME_BLOOD_FIXTURES")
  if [[ "$entry" == launch || "$entry" == tabModes || "$entry" == guard ]]; then
    targets+=(--goto "$HEME_BLOOD_FIXTURES/order.blood:10:18" "$HEME_BLOOD_FIXTURES/receipt.blood")
  fi
  if [[ "$entry" == guard ]]; then
    targets+=("$HEME_BLOOD_FIXTURES/nested/.private/receipt.blood" "$HEME_BLOOD_FIXTURES/nested\\.private\\receipt.blood"
      "$HEME_BLOOD_FIXTURES/local-link.blood" "$HEME_BLOOD_FIXTURES/external-link.blood"
      "$HEME_BLOOD_FIXTURES/linked/receipt.blood")
  fi
  if [[ "$entry" == resume* ]]; then
    saved="$HEME_BLOOD_FIXTURES"
    if [[ "$entry" == resumeExample ]]; then saved="$saved/project"; fi
    targets+=("$HEME_BLOOD_FIXTURES/scratch.txt" "$saved/order.blood" "$saved/receipt.blood")
  fi
  if [[ "$entry" == projects ]]; then
    targets=("$profile/both.code-workspace" --goto "$HEME_BLOOD_FIXTURES/order.blood:10:18"
      "$HEME_BLOOD_FIXTURES/receipt.blood" "$profile/other/order.blood" "$profile/other/receipt.blood")
  fi
  if [[ "$entry" == tabModes ]]; then
    targets+=("$HEME_BLOOD_FIXTURES/providers.blood" "$HEME_BLOOD_FIXTURES/scratch.txt"
      "$HEME_BLOOD_FIXTURES/.receipt.blood" "$HEME_BLOOD_FIXTURES/.private/receipt.blood"
      "$HEME_BLOOD_FIXTURES/large.blood" "$profile/outside.blood" "$HEME_BLOOD_FIXTURES/missing.blood"
      "$HEME_BLOOD_FIXTURES"/spare*.blood)
  fi
  HEME_BLOOD_ENTRY="$entry" timeout 90s "${display[@]}" "$editor" \
    "${args[@]}" --disable-gpu \
    --skip-welcome --skip-release-notes \
    --extensionDevelopmentPath="$profile/driver" \
    --extensionTestsPath="$PWD/editors/vscode/test.cjs" \
    "${targets[@]}" </dev/null 2>&1 | tee "$root/test.log"
  grep -q "Heme Blood passed $entry" "$root/test.log" || {
    echo "VS Code exited without the Blood test result. Check VSCODE_BIN ($editor)." >&2
    exit 1
  }
  diff -r "$profile/original" "$HEME_BLOOD_FIXTURES"
  diff -r "$profile/original/project" "$profile/other"
  cmp "$settings" "$root/data/User/settings.json"
  if [[ "$entry" == failure ]]; then
    grep -rEq --include='*Heme Blood*.log' 'ENOENT|create connection to server' "$root/data/logs"
  fi
done
