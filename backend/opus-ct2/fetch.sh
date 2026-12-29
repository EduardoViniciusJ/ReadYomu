#!/usr/bin/env bash
# Downloads the offline translation engine pinned in opus-ct2.lock into target/opus-ct2/,
# checking its SHA-256 before extracting. Run from anywhere (Git Bash on Windows).
# Where there is no engine yet, it does nothing: the app builds without it.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
out="$here/../../target/opus-ct2"
lock="$here/opus-ct2.lock"

case "$(uname -s)" in
  MINGW* | MSYS* | CYGWIN*) asset=opus-ct2-win-x64.zip ;;
  *) echo "No offline translation engine for $(uname -s) yet; building without it"; exit 0 ;;
esac

version="$(awk '$1 == "version" { print $2 }' "$lock")"
read -r _ sha library < <(awk -v a="$asset" '$1 == a' "$lock")

if [ -f "$out/$library" ] && [ "$(cat "$out/VERSION.lock" 2>/dev/null)" = "$version $sha" ]; then
  echo "Offline translation engine already in $out"
  exit 0
fi

mkdir -p "$out"
part="$out/$asset.part"
curl -fsSL --proto '=https' --retry 3 -o "$part" \
  "https://huggingface.co/EduardoVinicius/readyomu-offline-translation/resolve/$version/engine/$asset"

found="$(sha256sum "$part" | cut -d' ' -f1)"
if [ "$found" != "$sha" ]; then
  rm -f "$part"
  echo "SHA-256 mismatch for $asset: expected $sha, got $found" >&2
  exit 1
fi

rm -rf "$out/licenses" "$out/$library" "$out/VERSION.lock"
# 1 is only a warning: the archive has Windows separators, which unzip converts.
unzip -q -o "$part" -d "$out" || [ $? -eq 1 ]
rm -f "$part"
[ -f "$out/$library" ] && [ -d "$out/licenses" ]
echo "$version $sha" > "$out/VERSION.lock"
echo "Offline translation engine in $out/$library"
