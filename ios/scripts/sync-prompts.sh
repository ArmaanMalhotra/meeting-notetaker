#!/bin/bash
# Copies the Enhance prompt + templates from prompt-lab (the single source of truth) into the app.
# Run after editing anything in prompt-lab/prompts or prompt-lab/templates, then run check-core.sh.
set -euo pipefail
cd "$(dirname "$0")/../.."
DEST=ios/Packages/NotepadCore/Sources/NotepadCore/Resources
mkdir -p "$DEST/templates"
cp prompt-lab/prompts/enhance_system.md "$DEST/enhance_system.md"
rm -f "$DEST"/templates/*.json
cp prompt-lab/templates/*.json "$DEST/templates/"
echo "Synced prompt + $(ls prompt-lab/templates/*.json | wc -l | tr -d ' ') templates into $DEST"
