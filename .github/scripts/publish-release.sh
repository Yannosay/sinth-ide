#!/usr/bin/env bash
set -euo pipefail

cd "$(mktemp -d)"
gh release download "$TAG" --pattern 'Sinth.IDE*' --pattern latest.json
jq -e --arg version "${TAG#v}" --arg tag "/releases/download/$TAG/" '
  .version == $version
  and ((.platforms | keys | map(split("-")[0]) | unique) - ["darwin"] == ["linux", "windows"])
  and all(.platforms[]; (.url | contains($tag)) and (.signature | length > 0))' latest.json

mv ./*-setup.exe Sinth-IDE-Windows.exe
mv ./*.AppImage Sinth-IDE-Linux.AppImage
mv ./*.deb Sinth-IDE-Linux.deb
mv ./*.rpm Sinth-IDE-Linux.rpm
if jq -e '.platforms | keys | any(startswith("darwin"))' latest.json; then
  mv ./*.dmg Sinth-IDE-macOS.dmg
elif [ "${ALLOW_MISSING_MAC:-false}" != true ]; then
  echo "The macOS build is missing" >&2
  exit 1
fi

gh release upload "$TAG" Sinth-IDE-* --clobber
gh release edit "$TAG" --draft=false --latest
