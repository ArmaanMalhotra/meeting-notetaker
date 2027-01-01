# Development guide

## What this is
An open-source iPhone app that records conversations, transcribes them, and merges the user's rough notes with the transcript into AI-enhanced notes. Read `docs/SPEC.md` (what) and `docs/ARCHITECTURE.md` (how) before changing code.

## Current state
- `prompt-lab/` (Python 3.12+) is the Phase 1 tool for tuning the Enhance prompt. It works now.
- `web/` is the browser app (static ES modules, no build step; one vendored library, see rule 7), published to GitHub Pages by `.github/workflows/pages.yml`. `web/js/data.js` is generated from prompt-lab by `web/tools/build_data.py`, and `web/js/postprocess.js` must stay in parity with Python and Swift.
- `ios/` is the iPhone app (SwiftUI, iOS 17+, Apple Intelligence features gated to iOS 26).
  - `ios/Packages/NotepadCore` holds all non-UI logic. It is Swift 5.8-compatible and checked on macOS.
  - `ios/App` holds the screens plus the iOS services (AudioRecorder, LiveTranscriber, AppleModel, Keychain).
  - The Xcode project is generated from `ios/project.yml` by XcodeGen. Never hand-edit `project.pbxproj`.
- The simulator target is built in CI. Hardware checks are tracked in [the device plan](docs/DEVICE_TESTS.md).

## Hard rules
1. **No API keys in code or git.** Keys come from environment variables (prompt-lab) or the iOS Keychain (app). `.env` files are git-ignored.
2. **Private by default.** No telemetry and no analytics SDKs. Only the `LLMCloud` and cloud-transcription adapters may make network calls, and only after the user has given consent. The web app may also download a speech model from huggingface.co, after a dialog that says what it is and how big; nothing the user typed or recorded is ever part of that request.
3. **Never copy GPL/AGPL code.** MIT/Apache snippets need attribution in `THIRD_PARTY_NOTICES.md` plus a header comment. Never use the names or logos of Yogurt, Meetlaud or Granola.
4. **Never lose audio.** Any change to the recorder needs the on-device checks in the "Verification" section of `docs/ARCHITECTURE.md`.
5. **The user's notes are canonical.** Enhance must keep every line the user typed. `prompt-lab/postprocess.py` checks this deterministically, and the Swift port must too.
6. **Keep the prompts in one place.** `prompt-lab/prompts/` and `prompt-lab/templates/` are the source of truth. The iOS app (`ios/scripts/sync-prompts.sh`) and the web demo (`web/tools/build_data.py`) ship generated copies; CI fails if they drift.
7. **No third-party code on the page that handles API keys.** No CDNs, and the Content-Security-Policy stays tight. The one exception is the speech library in `web/vendor/`: pinned, downloaded and checksum-checked by `web/tools/vendor.py` when the site is deployed (it is not in git), served from this site, and imported only by three workers. `web/js/speech-worker.js` is given audio samples and nothing else. `web/js/rank-worker.js` is given the question and transcript lines, never keys or notes, and `web/js/voice-worker.js` is given ten seconds of sound at a time and nothing else. Both must switch off their own network access (`web/js/offline.js`) before they receive anything; a test checks that it really works.

## Commands
```bash
# prompt-lab
cd prompt-lab
python3 -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt
python -m pytest -q                       # offline tests, no API key needed
python enhance.py --help
```
```bash
# web demo
python3 web/tools/build_data.py  # regenerate web/js/data.js after prompt/template changes
python3 web/tools/run_tests.py   # browser tests in headless Chrome (a few seconds)
python3 web/tools/run_tests.py --real   # the same tests in real time, plus microphone and audio (what CI runs)
python3 web/tools/vendor.py      # download the speech library (once, to try on-device transcription locally)
python3 -m http.server 8000      # then open http://localhost:8000/web/

# iOS — work without Xcode (Command Line Tools only)
ios/scripts/check-core.sh        # builds NotepadCore with swiftc and runs 90+ logic checks
ios/scripts/typecheck-app.sh     # typechecks every App/*.swift file against the macOS SDK
ios/scripts/sync-prompts.sh      # copy prompt-lab prompts/templates into the app (then re-run check-core)
python3 prompt-lab/tools/make_parity_vectors.py   # regenerate Python↔Swift post-processing test vectors

# iOS — with Xcode
cd ios && xcodegen generate      # after editing project.yml (brew install xcodegen)
xcodebuild -project ios/Notepad.xcodeproj -scheme Notepad -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
cd ios/Packages/NotepadCore && swift run core-checks
```
- Any iOS-only API (UIKit, AVAudioSession, `.navigationBarTitleDisplayMode`, etc.) must sit behind `#if os(iOS)` or a wrapper in `App/Platform.swift`, so `typecheck-app.sh` keeps working.
- CI (`.github/workflows/ci.yml`) runs the prompt-lab tests, the core checks, and a full simulator build on GitHub's macOS runners.

## Style
- Small, focused changes. Every non-obvious *why* gets a short comment.
- Tests go with logic changes: chunker, post-processing, citations, storage, search.
