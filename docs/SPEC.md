# MVP product spec

## Positioning
> The private, open-source iPhone notepad for real-world conversations: your typed notes + AI, audio kept, saved as Markdown you own.

- **Primary use cases:** in-person meetings and 1:1s, lectures (with permission), interviews, voice notes.
- **Not in the MVP:** capturing audio from Zoom, Teams or Meet *on the phone*, or from phone calls. iOS forbids it. A Mac companion app may come later.

## MVP features (v0.1)
1. **Reliable recording**
   - Records through the built-in mic (preferred over AirPods in a room), and keeps going with the screen locked or the app in the background.
   - Pause and resume. A call interrupts the recording, then it resumes automatically.
   - Crash-safe: at most a few seconds are lost, and the recording is recovered on next launch.
   - Shows which input device is active. Won't start below 50 MB of free disk space and warns below 200 MB.
   - Live Activity / Dynamic Island with a timer and stop button. Control Center and Action Button "Start recording".
2. **Live transcript** on the phone (Apple SpeechAnalyzer) while recording, plus a **My notes** pane for typing.
3. **Enhance**, run after recording:
   - Combines the transcript, the user's notes and a template into notes.
   - **Users' lines** are shown in the primary colour; **AI lines** in secondary grey.
   - Each AI line has a citation chip. Tap it to play the audio from that moment.
   - Default engine is Apple Foundation Models (free, on-device; chunked map-reduce for long meetings). Optional engine: Claude with the user's own key.
   - Regenerate, or switch template and regenerate. Earlier versions are kept.
4. **Templates:** General (auto), 1:1, Stand-up, Customer discovery / User interview, Sales call, Team sync, Hiring interview, Lecture.
5. **Meeting screen:** tabs for Notes / My notes / Transcript, an audio player, and tap a transcript line to seek.
6. **Organise:** folders (a meeting can be in several), a list grouped by day, full-text search (title, notes, transcript), trash with undo.
7. **Export:**
   - Share sheet: Markdown, plain text, audio (.m4a).
   - Optional auto-save of `.md` + `.m4a` to a folder the user picks in Files or iCloud Drive, e.g. an Obsidian vault.
8. **Consent and privacy:**
   - A consent reminder before the first recording, which can be shown before every recording.
   - Per folder, an "I have permission to record" toggle (for lectures).
   - Before any data goes to a cloud provider, a screen names the provider and asks permission (App Store guideline 5.1.2(i)).
   - No account and no telemetry.
9. **Settings:** default template, AI engine (Apple / Claude), API keys (stored in the Keychain), the user's profile (name, role, company; used to personalise notes), and auto-export folder.

## v0.2–0.3
- **Speaker labels:** FluidAudio after the recording, or Deepgram with the user's key. Tap to rename a speaker, and the rename applies everywhere. Optional "this is my voice" enrolment.
- **Ask** across notes: scope to one meeting, a folder or everything. Answers have citations; uses hybrid search (keyword + on-device embeddings).
- App Intents: Start, Stop, Search, Get last note.
- Action items → Reminders / Calendar. Email recap.
- Import audio files (Voice Memos, Plaud, Files). Bookmarks ("mark this moment") during recording.
- Calendar-based titles and attendees. iCloud sync.

## Later
Apple Watch start/stop. iPad. A Mac companion (system-audio capture, the same Markdown folder, a local MCP server). Notion/Slack. Study tools.

## Non-goals
- Bots that join calls.
- Training on user data.
- Public share links by default.
- A server backend in v0.x.

## Success criteria for the MVP
- A 90-minute locked-screen recording survives a phone call and AirPods switching, with zero audio lost.
- On the owner's own meetings, Enhance notes are judged as good as Granola's or better (see `prompt-lab/eval`).
- The app builds from source using the README instructions.
