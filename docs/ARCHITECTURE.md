# Architecture (iPhone app, Phase 2)

Modelled on the iOS app in Yogurt (`FrigadeHQ/yogurt/ios`, MIT), plus patterns from Meetlaud (Apache-2.0). Both are **references only**: we write our own code. See `research/RESEARCH_REPORT.md` §3b for the teardown.

## As built (December 2026)
The first version was written without Xcode, so it is deliberately simpler than the target layout further down.
- **Packages:** one local package, `ios/Packages/NotepadCore`. It holds models, the SQLite + FTS5 store, templates, the post-processing reconciler (kept in parity with Python), the Claude client, Enhance (Claude single-call with citations, plus Apple map-reduce), Ask, Export, the Deepgram client, and the recording journal.
  - It is Swift 5.8-compatible, so `ios/scripts/check-core.sh` can build and test it with just the Command Line Tools.
- **App:** `ios/App` holds SwiftUI views plus the iOS services:
  - `AudioRecorder` (AVAudioEngine → 16 kHz PCM 60 s `.caf` segments → AAC `.m4a`).
  - `LiveTranscriber` (SFSpeechRecognizer, on-device when supported). SpeechAnalyzer is a later upgrade.
  - `AppleModel` (FoundationModels, iOS 26, behind `#if canImport`).
  - `KeychainKeyStore`.
- **Targets:** iOS 17+, Swift 5 language mode. The Swift 6 migration is a later step.
- **Not built yet:** Live Activity / widgets, App Intents, the DEBUG screen router, on-device diarization, CloudKit sync.

## Platform (target)
- **iOS 26+ only.** That gives us SpeechAnalyzer and Foundation Models without `#available` branches.
- Swift 6 with strict concurrency, SwiftUI.
- The project is defined in XcodeGen `project.yml` (or Xcode 27's JSON `.xcproj`). Agents never hand-edit `.pbxproj`.
- All logic lives in **local Swift packages** that can be tested with `swift test` on the Mac, without the simulator.

## Layout
```
App/                          composition root, dependency wiring, DEBUG launch-arg screen router
Extensions/RecordingWidgets/  Live Activity, Control Center control, AudioRecordingIntent / LiveActivityIntent
Packages/
  Domain/         entities + ports (protocols): TextModel, Transcriber, Diarizer, NoteStore, AudioRecorder
                  — no Apple frameworks, so it is fully testable
  Persistence/    SQLite (GRDB) + migrations + FTS5 search index
  AudioCapture/   AVAudioEngine recorder, interruption/route handling, crash-recovery journal
  Transcription/  SpeechAnalyzer live transcriber (+ file pass); Deepgram adapter (BYOK, opt-in)
  LLMApple/       Foundation Models adapter (default, free)
  LLMCloud/       Claude adapter (BYOK, opt-in; keys in Keychain)
  Enhance/        templates, chunker/map-reduce, prompt assembly, post-processing (user-line
                  preservation, [noted]/[ai] tags, citation → timestamp)  ← port of prompt-lab/
  Ask/            retrieval (FTS5, later + embeddings), prompt fitting, citation renumbering
  Features/       Home, Recording, Meeting, Folders, Search, Ask, Settings, Onboarding (SwiftUI)
  DesignSystem/   colours, type, components
  TestSupport/    FakeTextModel, sample meetings, test audio
Makefile          `make check`: builds, tests, lint, privacy rule (only LLMCloud/Transcription may import networking)
.github/workflows GitHub Actions: `swift test` on packages for every PR (free on public repos)
```

## Data model (SQLite)
| Table | Key columns |
|---|---|
| `meeting` | id, title, title_source (auto/user), started_at, ended_at, language, audio_path (relative), trashed_at |
| `folder`, `folder_member` | many-to-many with a position column; folder has `recording_permission` flag |
| `user_notes` | meeting_id, markdown, updated_at |
| `transcript_segment` | meeting_id, idx, start_ms, end_ms, text, speaker_id (nullable), is_final |
| `speaker` | id, meeting_id, label, display_name, is_me |
| `enhanced_note` | id, meeting_id, template_id, engine (apple/claude), model, markdown (with `[noted]`/`[ai]` tags), citations JSON (line → segment idx), created_at. **Versioned**: regeneration adds a row |
| `template` | id, name, purpose, sections JSON, built_in |
| `conversation`, `message` | Ask history; message has citations JSON |
| `job` | kind (enhance/diarize/transcribe), meeting_id, state, checkpoint, error |
| `search` (FTS5) | title, user_notes, enhanced, transcript — `unicode61 remove_diacritics 2` |

Audio is stored as `Recordings/<meeting-id>.m4a` with file protection `completeUnlessOpen`, so recording keeps going while the phone is locked.

## Recording pipeline (the highest-risk part, built first)
1. `AVAudioSession`:
   - Category `.playAndRecord`, mode `.spokenAudio`.
   - Prefer the built-in mic (AirPods only hear the wearer).
   - `UIBackgroundModes: audio`.
2. An `AVAudioEngine` input tap feeds three consumers: the file writer, the live transcriber and the level meter.
3. **Crash safety:**
   - Write the audio with `AVAssetWriter` as fragmented m4a (`movieFragmentInterval` ≈ 4 s). Every 10 s and after typing, write a sidecar `<id>.json` (in-progress transcript + notes).
   - **We must verify this with a force-kill test on the device.** Meetlaud found AAC files unreadable after SIGKILL. If ours fail, switch to 60-second raw PCM segments that are encoded when recording stops.
4. **Pause:** keep the mic open and drop samples. iOS won't let a background app restart the mic, so this is what makes resuming from the Lock Screen work.
5. **Interruptions:**
   - Calls and Siri: pause, then try to resume with backoff (0 / 0.5 / 1.5 / 3 s). If the app is in the background, notify the user.
   - Route change: reinstall the tap.
   - Media services reset: stop, keep the audio, tell the user.
6. **Recovery:** on launch, turn any orphaned m4a + json pairs into meetings.

## Transcription
- **Live:** SpeechAnalyzer + SpeechTranscriber with volatile results and audio time ranges.
  - Buffer about 90 s of audio while the language model downloads.
  - Start a fresh analyzer pass for each pause/resume span, offset to the recording clock.
- **After recording (optional):** Deepgram with the user's key, for speaker labels. FluidAudio diarization on the phone in v0.2.

## Enhance (ported from `prompt-lab/`)
- **Claude engine:**
  - Request order: the transcript as a citations-enabled custom-content document (one block per segment) with `cache_control`, then context, user notes and template, then the instruction.
  - Stream the result. Map citation `start_block_index` → segment → timestamp.
- **Apple engine:**
  - Map step: chunks of ≤6,000 characters, cut at speaker turns or lines. Each chunk becomes `[HH:MM:SS] fact` lines.
  - Reduce step: one call per template section. Read `contextSize` at runtime.
  - Halve the chunk and retry if the context is exceeded.
- **Post-processing (deterministic, both engines):**
  - Any output line that overlaps 60% or more with a user line is tagged `[noted]`.
  - Any user line missing from the output is restored.
  - `[ai]` lines without a citation are flagged.

## Verification (on a real iPhone; the simulator can't test this)
- 90-minute recording with the screen locked.
- Phone call mid-recording, then resume.
- AirPods in and out.
- Force-kill mid-recording → audio and notes recovered.
- Low-storage guard.
- Live Activity stop button.
