#!/usr/bin/env bash
# Downloads the PDFium library pinned in pdfium.lock into target/pdfium/,
# checking its SHA-256 before extracting. Run from anywhere (Git Bash on Windows).
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
out="$here/../../target/pdfium"
lock="$here/pdfium.lock"

case "$(uname -s)" in
  MINGW* | MSYS* | CYGWIN*) asset=pdfium-win-x64.tgz ;;
  Linux) asset=pdfium-linux-x64.tgz ;;
  Darwin) asset=pdfium-mac-univ.tgz ;;
  *) echo "unsupported system: $(uname -s)" >&2; exit 1 ;;
esac

version="$(awk '$1 == "version" { print $2 }' "$lock")"
read -r _ sha library < <(awk -v a="$asset" '$1 == a' "$lock")
name="$(basename "$library")"

if [ -f "$out/$name" ] && [ "$(cat "$out/VERSION.lock" 2>/dev/null)" = "$version $sha" ]; then
  echo "PDFium $version already in $out"
  exit 0
fi

mkdir -p "$out"
part="$out/$asset.part"
curl -fsSL --retry 3 -o "$part" \
  "https://github.com/bblanchon/pdfium-binaries/releases/download/$version/$asset"

if command -v sha256sum > /dev/null; then
  found="$(sha256sum "$part" | cut -d' ' -f1)"
else
  found="$(shasum -a 256 "$part" | cut -d' ' -f1)"
fi
if [ "$found" != "$sha" ]; then
  rm -f "$part"
  echo "SHA-256 mismatch for $asset: expected $sha, got $found" >&2
  exit 1
fi

tar -xzf "$part" -C "$out" --strip-components="$(tr -cd / <<< "$library" | wc -c)" "$library"
rm -rf "$out/licenses"
tar -xzf "$part" -C "$out" LICENSE licenses
rm -f "$part"
echo "$version $sha" > "$out/VERSION.lock"
echo "PDFium $version in $out/$name"
