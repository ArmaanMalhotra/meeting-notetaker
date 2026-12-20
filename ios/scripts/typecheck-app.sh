#!/bin/bash
# Typechecks the whole iOS app (App/**/*.swift) against the macOS SDK, using only the Command Line Tools.
# This catches most compile errors without Xcode. iOS-only APIs are stubbed in App/Platform.swift (#else).
# The real build is `xcodebuild` (see .github/workflows/ios.yml) once Xcode is installed.
set -euo pipefail
cd "$(dirname "$0")/.."
PKG=Packages/NotepadCore
OUT=$(mktemp -d)
swiftc -parse-as-library -emit-module -module-name NotepadCore -target arm64-apple-macos13.0 \
  -emit-module-path "$OUT/NotepadCore.swiftmodule" \
  $PKG/Sources/NotepadCore/*.swift scripts/shim/BundleModule.swift
swiftc -typecheck -target arm64-apple-macos13.0 -I "$OUT" -parse-as-library $(find App -name '*.swift') "$@"
echo "App typecheck OK"
