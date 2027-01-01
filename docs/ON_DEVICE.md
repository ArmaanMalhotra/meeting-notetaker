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

We measured it again on 20 more new conversations: 2 of 30 changes noticed, and nothing wrongly crossed out.

So a line that isn't crossed out may still be out of date. For medicines we don't rely on this: if another dose or medicine comes up later, the notes show that line as well. **Always check a dose against what you were given in writing.**

On 7 longer invented meetings, the notes contained 53% of the facts someone else had listed as important, and no number that wasn't said at the moment the line points to. If a line with a number, a date or an open question didn't make it into the notes, the page says so and shows it. The scripts are `notes_eval.mjs` and `changes_eval.mjs` in [prompt-lab/eval](../prompt-lab/eval).

### A language model we tried and left out

We hoped an optional download of about 500 MB would notice more of those changes. Qwen3.5-0.8B (Apache-2.0, so free to use and link to) ran in the browser on the graphics chip. It proposed what had changed, and our rules checked each proposal against the transcript before marking anything.

The bar was set before the final test: notice at least 10 of 30 changes, with at least 80% of its marks right, and at most 1 of 6 conversations without a change marked.

| On 20 new conversations | Changes noticed | Marks that were wrong |
|---|---|---|
| Rules alone (what the app does) | 2 of 30 | 0 of 5 |
| Model alone | 3 of 30 | 12 of 15 |
| Both together | 4 of 30 | 12 of 19 |

It also marked something in 3 of the 6 conversations where nothing changed. On the conversations we had developed it with, it looked good (14 of 24, and 1 of 18 marks wrong), which is why we keep fresh ones aside. Crossing out something that still holds is worse than missing a change, so **it isn't in the app**. For Ask it added almost nothing over the stricter rule below. We also tried SmolLM2-1.7B (1.1 GB) and a 249 MB model trained to spot contradictions; neither was usable for this.

## Ask

Ask looks for the moment that answers your question and quotes it. It never writes an answer of its own, so it can pick the wrong line but it can't make one up. It says so when something was left open, when it isn't sure, and when it found nothing.

It works right away by comparing words (`web/js/ask.js`). After your first answer it asks, once, whether it may also download a small language model (31 MB). Nothing is downloaded unless you say yes, and you can change your mind in Settings. The model gives each line a score for how well it answers the question, which helps when you put things differently from the people in the room. If it changes the answer you were just given, the answer says it was updated.

**It would rather say it found nothing than show you the wrong line.** A line has to be clearly likelier than "nobody said" before it is given as an answer. When the words of your question were said but no line is a likely answer, it says so: "I'm not sure this answers it. The closest thing said:" or where the word comes up. It only says "I couldn't find that" when it has no word to go on. We made this stricter on 1 January 2027. Here is what that did:

| | Right | Partly | Found nothing, though it was said | Wrong line |
|---|---|---|---|---|
| Words alone, before | 36% | 1% | 25% | 38% (29% without a warning) |
| Words alone, now | 35% | 1% | 43% | 22% (13% without a warning) |
| With the small model, before | 38% | 5% | 23% | 35% (27% without a warning) |
| **With the small model, now** | **43%** | 2% | 35% | 20% (15% without a warning) |

These are 120 questions about 20 invented meetings, written by an AI helper that hadn't seen how Ask works, and kept aside until the end. The rule for keeping the stricter threshold was fixed before they were opened (it then scored 34% right and 21% wrong on words alone, 43% and 17% with the model). "Now" also has the "closest thing said" answers, which were added later the same day, chosen on other questions, and measured on these a second time: fewer misses, a few more wrong lines, all of them with a warning. A quarter of the questions are about things nobody said, where saying so is the right answer, and that is where most of the gain is. For questions that do have an answer in the meeting, the model finds 28% (35% before) and misses about half. **So finding nothing doesn't mean it wasn't said:** try other words, or search the transcript. And check the quote before you rely on it, or add an AI key in Settings for harder questions.

Another way to read it: when it did show a line, that line was the wrong one about 4 times in 10 with the small model (more than half the time before), and about half the time on words alone.

"Without a warning" means the answer didn't say it might be wrong. An earlier set of 117 questions about 7 meetings gives better numbers (54% right and 19% wrong lines with the model), so expect this to vary a lot between meetings. On our own sample meetings it does far better still, but it was built with those, so that says little about yours.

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

### Who is talking
For a recording of a few people in one room, the transcript offers **Label who's talking** (on a computer, about 15 MB to download, once). It goes by sound alone. Each line gets the person who talks most in it: Speaker 1, Speaker 2 and so on. A line where that isn't clear gets no name, and asks **Who?** instead. Tap a name to give that line to someone else or to change the name everywhere. Undo takes all of it back.

We tested it once on four recorded meetings of four people each, three acted out to a scenario and one real, with a microphone on the table (the [AMI corpus](https://groups.inf.ed.ac.uk/ami/corpus/), CC BY 4.0), with transcripts made by this app. The settings had been chosen on two other meetings, and the bar fixed before the test: at least 85% right, at most 20% left without a name.

| | Right moments | Lines given to the person who talks most in them | Left without a name | Voices found |
|---|---|---|---|---|
| ES2004a | 97% | 91% | 7% | 4 of 4 |
| IS1009a | 94% | 83% | 7% | 4 of 4 |
| TS3003a | 95% | 85% | 1% | **2 of 4** |
| EN2002a | 94% | 85% | 10% | 4 of 4 |
| **All four** | **95%** | **86%** | **7%** | |

- "Right moments" are those where the person named on the line is talking. When two people talk at once, either counts as right. If every word spoken over someone else counts as wrong instead, the four score 75% to 91%; no labelling with one name per line could have scored above 79% to 95%.
- **Someone who says little can be missed**, and their lines then carry another person's name. That happened to two people in one of the four meetings.
- About 1 line in 7 has the wrong name. Nearly half of those are three words or fewer.
- A 16-minute recording took 75 seconds on one Apple-silicon Mac. It isn't offered on phones, where we haven't tried it.

### What it can't do yet
- Recordings over 200 MB can't be opened in the browser. Export the audio alone, for example as .m4a.
- It has not been tested on a real phone.

### How it is kept safe
- The speech library ([web/vendor](../web/vendor/README.md)) is served from this site, not a CDN. Each deploy downloads it from npm and refuses to publish if its checksum is not the one we pinned.
- For recordings, it runs in a separate worker that is given audio samples and nothing else.
- For Ask, it runs in another worker that is given your question and the transcript lines, never keys or notes. That worker switches off its own network access as soon as the model has loaded, before it is given any text.
- For telling voices apart, a third worker is given ten seconds of sound at a time and nothing else. It switches off its network access in the same way. A test checks that a worker really can't send anything afterwards.
- Each model is pinned to an exact version.
- Silence is cut out before the model sees it, because speech models tend to invent words when they hear nothing.
