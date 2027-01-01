# What runs on your own device

The web app needs no account and no API key. This page says how that works, what it costs you, and how well it does.

## Notes and Catch me up

`web/js/instant.js` organises your notes and the transcript with plain rules. There is no AI model and nothing to download. It finds the lines that matter (jobs, decisions, numbers, open questions), tidies them, and links each one to the moment it was said. It shortens what people said ("I lean 6.99" becomes "Priya leans 6.99") but never adds to it: each rewrite is checked, and if a number, a name, a "not" or a "maybe" would be lost, a version closer to the original is used. An AI provider writes smoother notes, and you can add one in Settings.

**When something changed during the meeting**, the notes show what holds now, with the old version crossed out beneath it. This only works when the change is said plainly ("let me switch you to…", "make that Friday", "it's 48, not 62"). People are often more casual than that, and then it is missed:

| Measured on invented conversations | |
|---|---|
| Changes noticed, in 18 new conversations kept aside until the end | 1 of 13 |
| Changes noticed, in the 18 conversations used to build it | 7 of 11 |
| Lines wrongly crossed out, in all 36 | 0 |

So a line that isn't crossed out may still be out of date. For medicines we don't rely on this: if another dose or medicine comes up later, the notes show that line as well. **Always check a dose against what you were given in writing.**

On 7 longer invented meetings, the notes contained 48% of the facts someone else had listed as important, and no number that wasn't said at the moment the line points to. The scripts are `notes_eval.mjs` and `changes_eval.mjs` in [prompt-lab/eval](../prompt-lab/eval).

## Ask

Ask looks for the moment that answers your question and quotes it. It never writes an answer of its own, so it can pick the wrong line but it can't make one up. It says so when something was left open, when it isn't sure, and when it found nothing.

It works right away by comparing words (`web/js/ask.js`). After your first answer it asks, once, whether it may also download a small language model (31 MB). Nothing is downloaded unless you say yes, and you can change your mind in Settings. The model gives each line a score for how well it answers the question, which helps when you put things differently from the people in the room. If it changes the answer you were just given, the answer says it was updated.

How often it gets it right:

| | Right | Partly | Found nothing, though it was said | Wrong line |
|---|---|---|---|---|
| Before (31 December 2026) | 39% | 5% | 19% | 37% |
| Now, words alone | 45% | 0% | 18% | 37% (25% without a warning) |
| **Now, with the small model** | **56%** | 2% | 15% | 27% (21% without a warning) |

These are 117 questions about 7 invented meetings that were kept aside until the end and not used to build it. A quarter of the questions are about things nobody said, and a fifth about things left undecided. "Without a warning" means the answer didn't say it might be wrong. On our own sample meetings it does much better (88% right), but it was built with those, so that number says little about yours. **So check the quote before you rely on it**, or add an AI key in Settings for harder questions.

In a long meeting the model only reads the likeliest lines, to keep the wait to a few seconds. We haven't measured what that costs. The questions, the meetings and the scripts are in [prompt-lab/eval](../prompt-lab/eval), and the scores can be repeated with `ask_ranks.mjs` and `ask_eval.mjs`.

The model is MiniLM-L6 trained for search on MS MARCO, by the Sentence Transformers team (Apache-2.0). We compared six models from 23 to 148 MB. The bigger ones weren't better at this.

## Turning recordings into text

Upload a recording and it is transcribed in your browser. The recording never leaves your device. The first time, you choose a speech model to download from huggingface.co. Your browser keeps it, so later recordings work offline.

| Model | Download | Runs on | Word errors* | Speed* |
|---|---|---|---|---|
| Cohere Transcribe 2 Nano ("Best accuracy") | 385 MB | graphics chip (WebGPU) | 4.0% | about 10x real time |
| Whisper base ("Smaller download") | 88 MB | processor | 9.0% | about 2.7x real time |
| Whisper tiny ("Smallest download", offered on phones) | 52 MB | processor | 12.3%** | about 4.9x real time |

\* Measured on 31 December 2026 on one Apple-silicon Mac in Chromium, with 135 seconds of **computer-generated** speech reading three of our sample meetings. Real rooms, accents and people talking over each other will be harder, and other computers may be slower. Treat these as a way to compare the models, not a promise.
\** Measured with the English-only version. The app uses the version that knows many languages.

We also tried Whisper small on the graphics chip: 7.1% word errors for a 410 MB download, so it was worse than the first model at about the same size.

### While you record
Settings → Live transcript → **On this device** uses the same models live. Recording starts at once, even while the model is still downloading; the words catch up. The sound is cut at pauses and written down a piece at a time, so text appears a few seconds after someone stops for breath, and at most about 15 seconds into a long speech plus the time the model needs.

One test, on the same Mac, with one 79-second **computer-generated** conversation played into the browser as its microphone: no wrong words of 213 with "Best accuracy" and 8 (3.8%) with "Smaller download". Text appeared 2 to 12 seconds after it was said, once the model had loaded. That is a check that it works, not a promise for real rooms.

If the browser's own speech recognition picks up nothing, the recording is still saved, and one button turns it into text this way.

**Calls.** Chrome and Edge on a computer can share the sound of a tab or the screen. The two sides are transcribed separately and marked “Me” and “Them”. If you use speakers instead of headphones, your microphone hears the others too; lines of yours that repeat theirs at the same moment are left out. We tested this with made-up voices played into the browser, not on a real call.

### What it can't do yet
- **It doesn't tell apart several people in one room.** Add a Deepgram key if you need that.
- Recordings over 200 MB can't be opened in the browser. Export the audio alone, for example as .m4a.
- It has not been tested on a real phone.

### How it is kept safe
- The speech library ([web/vendor](../web/vendor/README.md)) is served from this site, not a CDN. Each deploy downloads it from npm and refuses to publish if its checksum is not the one we pinned.
- For recordings, it runs in a separate worker that is given audio samples and nothing else.
- For Ask, it runs in another worker that is given your question and the transcript lines, never keys or notes. That worker switches off its own network access as soon as the model has loaded, before it is given any text.
- Each model is pinned to an exact version.
- Silence is cut out before the model sees it, because speech models tend to invent words when they hear nothing.
