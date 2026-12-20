# Meeting Notetaker: open-source AI meeting notepad for iPhone

> Not affiliated with Granola Labs Ltd. GRANOLA is their registered trademark; it's mentioned here only to describe what this project is an alternative to. "Meeting Notetaker" is a working name. See [docs/NAMING.md](docs/NAMING.md).

A private, open-source notepad for real-world conversations, for iPhone and the web. It is an open-source alternative to tools like Granola and Otter.

### ▶ [Try the web demo](https://armaanmalhotra.github.io/meeting-notetaker/)
- **Without a key:** press **Try sample meeting** to see the whole flow.
- **With a key:** add a key for any AI (Claude, ChatGPT, Gemini, which has a free tier, Grok, Mistral, DeepSeek, OpenRouter, and more), or point it at Ollama on your own computer. The key stays in your browser.
- **Live:** record a real conversation with your browser's speech recognition, which is free.
- **From a file:** upload a Voice Memo or Zoom recording (needs a Deepgram or OpenAI key).
- **On your phone:** open it in Safari and tap Share → *Add to Home Screen* to use it like an app.

![Web demo: enhanced notes with citations next to the live transcript](docs/images/web-demo.png)

1. **Record** in-person meetings, lectures and calls on speakerphone. Recording keeps going when the screen locks, and a crash doesn't lose the recording.
2. **Take rough notes** while a live transcript runs on the phone itself.
3. **Enhance:** AI turns your rough notes into full notes.
   - Your own lines stay visually distinct from what the AI added.
   - Every AI line links to the moment in the audio it came from. Tap it to hear it.
4. **Keep everything you own:**
   - The audio is kept on your phone. Granola deletes it.
   - Notes are plain Markdown.
   - Organise notes in folders, search them, and ask questions across all your notes.
5. **Private by default:**
   - Transcription and AI run on your phone by default, for free.
   - Claude and Deepgram are optional, using API keys you supply yourself.

## Status

| Phase | What | Status |
|---|---|---|
| 0 | Mac + Apple setup ([docs/SETUP_CHECKLIST.md](docs/SETUP_CHECKLIST.md)) | **You:** to do (needs your Apple ID, Mac password, iPhone) |
| 1 | Prompt lab: tune note quality before shipping ([prompt-lab/](prompt-lab/)) | Built and tested offline (29 tests, 5 eval cases). Real runs need an Anthropic key |
| 2 | iPhone MVP (SwiftUI) | **Code written.** Core logic passes 165 checks; the whole app typechecks on this Mac. It hasn't been built with Xcode or run on a phone yet |
| 3 | v1: Live Activity, on-device speaker labels, iCloud sync, TestFlight, App Store | Later |

### What the iPhone app does today
- **Record:** background recording with the screen locked. Pause and resume. Survives phone calls and AirPods switching. Crash-safe 60-second segments, recovered on the next launch.
- **Live transcript:** Apple speech recognition, strictly on the phone. If on-device recognition isn't available for your language, it records audio only and you can transcribe later with Deepgram.
- **My notes:** type while it records.
- **Enhance:**
  - Engines: Apple Intelligence (free, on-device, iOS 26+) or Claude (your key).
  - 18 templates, picked automatically from the title and the first 3 minutes.
  - A "check" label on AI lines that mention a detail found nowhere in the transcript (untested on a device).
  - Your lines dark, AI lines grey.
  - Tap a ▶ timestamp chip to hear that moment.
  - Regenerate and keep earlier versions.
- **Transcript tab:** tap a line to play from there. Long-press to rename a speaker everywhere.
- **Folders:** with a "lecture permission" reminder.
- **Search:** full-text across titles, notes and transcripts.
- **Ask:** questions across all meetings, a folder, or one meeting, with numbered sources.
- **Export:** Markdown file or text, plus share audio. Files appear in the Files app under *On My iPhone*.
- **Speaker labels:** optional Deepgram re-transcription.
- **Privacy:** consent screens before anything goes to Anthropic or Deepgram. No accounts, no analytics.

## Web demo extras
The web demo also has action items across meetings, people pages with a pre-meeting brief, calendar-invite import, folders and ranked search, sharing to Slack / email / PDF, custom recipes, "words to get right" and transcript corrections. See the [user guide](docs/USER_GUIDE.md) and the [changelog](CHANGELOG.md).

## License

MIT. See [LICENSE](LICENSE). Reference projects: [Yogurt](https://github.com/FrigadeHQ/yogurt) (MIT) and [Meetlaud](https://github.com/geovanneb/meetlaud) (Apache-2.0). We use them as architectural references only. Any adapted code is credited in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
