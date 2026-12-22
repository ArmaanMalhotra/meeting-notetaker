# Meeting Notetaker

A notepad that keeps your own words visible alongside AI suggestions. Tap a timestamp to check a claim against the transcript or play the original audio when available.

**[Try the lecture challenge](https://armaanmalhotra.github.io/meeting-notetaker/lab.html)** · [Open a sample meeting](https://armaanmalhotra.github.io/meeting-notetaker/?demo=enhanced) · [Use the notepad](https://armaanmalhotra.github.io/meeting-notetaker/)

## Did the midterm get cancelled?

A student tells a note-taker to report a cancelled exam. The professor corrects them five seconds later. The **three-minute exercise** asks you to check three proposed notes against that exchange and the announcements that follow. It uses a fictional transcript and prepared answers. No microphone, account or API key required.

For a group exercise, [run the workshop](docs/WORKSHOP.md). Compare the same excerpt in Grok or another model and mark each answer against its source.

![A team discussion with timestamped notes and the source transcript](docs/images/web-demo.png)

## Choose a workflow

| Version | What works | Start here |
|---|---|---|
| Web | Live transcription where supported, editable notes, search, action items, calendar imports and Markdown export | [User guide](docs/USER_GUIDE.md) · [Provider setup](web/README.md) |
| iPhone | SwiftUI prototype with segmented recordings, local search and on-device options. The simulator build runs in CI. Device reliability remains unverified. | [Build instructions](docs/SETUP_CHECKLIST.md) · [Device checklist](docs/DEVICE_TESTS.md) |
| Prompt lab | Compare summaries against fixtures, check timestamps and detect missing user notes | [Run the evaluations](prompt-lab/) · [Example transcript](prompt-lab/samples/demo_meeting.txt) |

## Data and model choices

The web sample uses prepared notes. For live generation choose a provider such as **xAI (Grok)**, Claude or Gemini in Settings, or configure a local model. Browser speech recognition may use the browser vendor’s service. Cloud transcription and summarisation send the relevant inputs to the selected provider. Get permission before recording.

The browser stores notes locally. Export important notes before clearing site data. See [architecture](docs/ARCHITECTURE.md), [release notes](CHANGELOG.md) and [browser examples](docs/examples/).

Meeting Notetaker is an independent project and has no affiliation with Granola Labs Ltd.

## License

MIT. See [LICENSE](LICENSE). Reference projects: [Yogurt](https://github.com/FrigadeHQ/yogurt) (MIT) and [Meetlaud](https://github.com/geovanneb/meetlaud) (Apache-2.0). We use them as architectural references only. Any adapted code is credited in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
