#!/usr/bin/env bash
# Builds the readyomu-mcp sidecar in release and copies it with the name Tauri
# expects (readyomu-mcp-<target triple>). Then package with:
#   npm --prefix frontend run tauri -- build --config tauri.sidecar.conf.json
# The sidecar stays out of tauri.conf.json so that cargo test and clippy do not
# need it built first. Run from anywhere (Git Bash on Windows).
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$here/../.."
triple="$(rustc -vV | awk '$1 == "host:" { print $2 }')"
case "$triple" in
  *windows*) ext=.exe ;;
  *) ext= ;;
esac

cargo build --manifest-path "$root/Cargo.toml" -p readyomu-mcp --release --locked
cp "$root/target/release/readyomu-mcp$ext" "$here/readyomu-mcp-$triple$ext"
echo "sidecar ready: backend/binaries/readyomu-mcp-$triple$ext"
