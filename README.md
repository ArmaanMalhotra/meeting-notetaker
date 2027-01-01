# Meeting Notetaker

Write a few words during a meeting. When it ends, your words and the conversation become one page of notes, and every line links back to the moment it was said.

### [Open it and start a note](https://armaanmalhotra.github.io/meeting-notetaker/)

It runs in your browser. No account, no install, no API key. Free and open source.

![A meeting's full notes next to its transcript](docs/images/note.png)

## How it works

1. **Press New note** and jot what matters to you, however roughly.
2. **Press Record**, or upload a recording you already have.
3. **Press Stop.** The full notes write themselves. Your lines are all kept and stand out in dark text; lines from the conversation are grey, each with a time you can tap to check it.

Not in a meeting? Choose **Watch an example** and it plays a made-up one, or press **Skip to the notes** to see the result at once.

| Your notes, by day | On a phone |
|---|---|
| ![Home page with a list of notes](docs/images/home.png) | <img src="docs/images/phone.png" alt="Full notes on a phone" width="260"> |

## What you can do

- **Ask anything**, about one note or all of them: "What did we decide about pricing?"
- **Action items** from every meeting in one list, with owners and due dates. Tick them off or send them to your calendar.
- **People**: before you meet someone again, see what you last discussed and what's still open.
- **Fill a section**: write a heading, press ⌘J, and it fills in from what has been said so far.
- **Catch me up** if you drifted off for a few minutes.
- **Record both sides of a call** in Chrome or Edge on a computer. Your lines are marked “Me”, theirs “Them”.
- **Start from a calendar invite**: title, attendees and agenda are filled in.
- **Send a note as a link.** It opens without an account, and nothing is uploaded: the note is inside the link. Or share a file, a short version, Slack, email or PDF.
- 18 layouts (1:1, lecture, interview, doctor visit and more), picked automatically. Folders, search, dark mode, works offline once opened.

The [user guide](docs/USER_GUIDE.md) walks through all of it.

## Where your data goes

| | By default | If you choose to |
|---|---|---|
| **Your notes** | Stay in this browser. Clearing its data deletes them, so back them up in Settings. | |
| **Writing the notes, Ask** | [On your device](docs/ON_DEVICE.md), by picking out what was said. Ask offers a small search model (31 MB) for better answers. Nothing you write or say is sent. | Add a key for Claude, Gemini, ChatGPT, Grok or others for smoother, reworded notes. Then the notes and transcript go to that company. |
| **Uploaded recordings** | Turned into text [on your device](docs/ON_DEVICE.md), after a one-time model download. | Deepgram or OpenAI, with your key. |
| **Live transcript** | Your browser's speech recognition. **Chrome sends the audio to Google; Safari may send it to Apple.** Firefox doesn't have it, so there it runs on your device. | [On your device](docs/ON_DEVICE.md), after a one-time model download. Or Deepgram or OpenAI, with your key. |

There is no server and no tracking. Always ask before you record people.

## What it can't do yet

- Record both sides of a call outside Chrome or Edge on a computer. Elsewhere it records the microphone only.
- Tell several people in one room apart, unless you add a Deepgram key.
- Match a large AI model's writing by default. The on-device notes shorten what people said rather than summarise it.

## Also in this repository

- [`ios/`](ios/): a SwiftUI iPhone app. It builds in CI but has not been tested on a real phone. [Build instructions](docs/SETUP_CHECKLIST.md)
- [`prompt-lab/`](prompt-lab/): the prompts, templates and test meetings behind the notes, with tools to score them.
- [A three-minute classroom exercise](https://armaanmalhotra.github.io/meeting-notetaker/lab.html) on checking AI notes against what was said, with a [workshop guide](docs/WORKSHOP.md).
- [How it is built](docs/ARCHITECTURE.md) · [Working on the code](AGENTS.md) · [Five-minute phone test](docs/PHONE_TEST.md) · [What changed](CHANGELOG.md)

The web app is plain JavaScript with no build step. To run it: `python3 -m http.server 8000`, then open `http://localhost:8000/web/`.

## License

MIT. See [LICENSE](LICENSE). Libraries, models and reference projects are credited in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). This is an independent project, not affiliated with Granola Labs Ltd.
