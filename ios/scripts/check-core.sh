#!/bin/bash
# Builds NotepadCore + core-checks with plain swiftc and runs the checks.
# Works with only the Command Line Tools installed (no Xcode). With Xcode, `swift run core-checks`
# inside Packages/NotepadCore does the same thing.
set -euo pipefail
cd "$(dirname "$0")/.."
PKG=Packages/NotepadCore
OUT=$(mktemp -d)
swiftc -parse-as-library -emit-library -emit-module -module-name NotepadCore \
  -o "$OUT/libNotepadCore.dylib" -emit-module-path "$OUT/NotepadCore.swiftmodule" \
  -Xlinker -install_name -Xlinker @rpath/libNotepadCore.dylib \
  $PKG/Sources/NotepadCore/*.swift scripts/shim/BundleModule.swift -lsqlite3
swiftc -I "$OUT" -L "$OUT" -lNotepadCore -Xlinker -rpath -Xlinker "$OUT" \
  $PKG/Sources/CoreChecks/main.swift -o "$OUT/core-checks"
NOTEPADCORE_RESOURCES="$PWD/$PKG/Sources/NotepadCore" "$OUT/core-checks"
