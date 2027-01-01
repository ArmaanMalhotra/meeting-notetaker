<h1 align="center"><img src="web/icons/icon-192.png" width="72" alt=""><br>Meeting Notetaker</h1>
<p align="center">Write a few words during a meeting. When it ends, your words and the conversation become one page of notes, and every line from the conversation links back to the moment it was said.</p>
<h3 align="center"><a href="https://armaanmalhotra.github.io/meeting-notetaker/">Open the app</a></h3>
<p align="center">Free, in the browser on your computer or phone. No account, no install, no key.</p>

<p align="center"><a href="https://armaanmalhotra.github.io/meeting-notetaker/"><img src="docs/images/clip.gif" width="820" alt="Real screens, with a made-up meeting: four rough notes while the meeting plays, the full notes, the quote behind one line, and an answer saying that pricing is still open"></a></p>

**Try it in ten seconds:** press **Watch an example**, then **Skip to the notes**.

## What you get

- **Notes that write themselves.** Press Record, or upload a recording. Everything you typed is kept and stands out; lines from the conversation are grey, each with a time you can tap to check it.
- **Gaps you can see.** If a line with a number, a date or an open question didn't make it into the notes, the page says so and shows it.
- **Ask**, about one note or all of them: "What did we decide about pricing?" By default it answers with quotes, not sentences of its own.
- **Action items** from every meeting in one list, with owners and dates.
- **Who said what.** On a computer, one click labels the voices in a recording, on your device. Calls in Chrome or Edge record both sides, marked “Me” and “Them”.
- **Send a note as a link.** The note is inside the link, so nothing is uploaded and nobody needs an account. Or share a file, an email or a PDF. The lines you typed are left out unless you say so.
- **18 layouts** (1:1, lecture, interview, doctor visit and more), picked for you. Calendar invites, folders, search, dark mode, and it opens offline.

<details>
<summary>More screens</summary>

| Your notes, by day | On a phone |
|---|---|
| ![Home page with a list of notes from made-up meetings](docs/images/home.png) | <img src="docs/images/phone.png" alt="Full notes on a phone-sized screen" width="260"> |

</details>

The [user guide](docs/USER_GUIDE.md) walks through all of it.

## What it can't do

- **Write like a large AI model**, unless you add a key for one. By default, notes are picked out of what people said and shortened, not summarised. In our invented test meetings they held about half of the facts that mattered.
- **Reliably find every answer.** On 120 questions about new invented meetings, with the small search model, Ask found nothing for about half of those that had an answer, and about 4 in 10 of the lines it did show were the wrong ones. Check the quote. [How we measured](docs/ON_DEVICE.md#ask).
- **Notice every change of plan.** When a date or a dose changes in passing, the old one is usually not crossed out. Always check a dose against what you were given in writing.
- **Always know who is talking.** On a computer it can label the voices in a recording, and in our test about 1 line in 7 got the wrong name. Someone who says little can be missed. [The test](docs/ON_DEVICE.md#who-is-talking).
- **Record both sides of a call** on a phone, in Safari or in Firefox. There it hears the microphone only.

It has been tested in desktop Chrome and in simulated phones, not yet on a real one.

## Where your data goes

There is no server and no tracking. Notes stay in your browser, and clearing its data deletes them, so back them up in Settings. You can delete part of a meeting, with its sound, if something shouldn't be kept.

| | By default | If you choose to |
|---|---|---|
| **Live transcript** | Your browser's speech recognition. **Chrome sends the audio to Google; Safari may send it to Apple.** Firefox has none, so there it runs on your device. | [On your device](docs/ON_DEVICE.md), after a one-time model download. Or Deepgram or OpenAI, with your key. |
| **Uploaded recordings** | Turned into text [on your device](docs/ON_DEVICE.md), after a one-time model download. | Deepgram or OpenAI, with your key. |
| **Writing notes, Ask** | [On your device](docs/ON_DEVICE.md). Ask offers a small search model (31 MB) for better answers. | Claude, Gemini, ChatGPT, Grok or others, with your key. The notes and transcript then go to that company. |

Always ask before you record people. The app reminds you, with a line you can read out.

## Develop

[![CI](https://github.com/ArmaanMalhotra/meeting-notetaker/actions/workflows/ci.yml/badge.svg)](https://github.com/ArmaanMalhotra/meeting-notetaker/actions/workflows/ci.yml)

Plain JavaScript, no build step.

```bash
python3 -m http.server 8000                   # then open http://localhost:8000/web/
python3 web/tools/run_tests.py                # quick tests, in Chrome
python3 web/tools/run_tests.py --real         # everything, with a fake microphone and real storage
```

- [`web/`](web/) is the app. [How it is built](docs/ARCHITECTURE.md) · [Working on the code](AGENTS.md) · [What changed](CHANGELOG.md) · [Five-minute phone test](docs/PHONE_TEST.md)
- [`prompt-lab/`](prompt-lab/) has the prompts, layouts and invented test meetings, with tools to score the notes and answers.
- [`ios/`](ios/) is an unreleased iPhone app in SwiftUI. It builds in CI, where its core logic checks pass, but it has never run on a real phone. [Build instructions](docs/SETUP_CHECKLIST.md)
- [A three-minute classroom exercise](https://armaanmalhotra.github.io/meeting-notetaker/lab.html) on checking AI notes against what was said, with a [workshop guide](docs/WORKSHOP.md).

## Credits

MIT licensed: see [LICENSE](LICENSE). Libraries, models and reference projects are credited in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). An independent project, not affiliated with Granola Labs Ltd.
