# What runs on your own device

The web app needs no account and no API key. This page says how that works, what it costs you, and how well it does.

## Notes, Ask and Catch me up

`web/js/instant.js` organises your notes and the transcript with plain rules. There is no AI model and nothing to download. It finds the lines that matter (jobs, decisions, numbers, open questions), tidies them, and links each one to the moment it was said. It picks out what people said; it does not rewrite it. An AI provider writes smoother notes, and you can add one in Settings.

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

### What it can't do yet
- **It doesn't label who is speaking.** Add a Deepgram key if you need that.
- Recordings over 200 MB can't be opened in the browser. Export the audio alone, for example as .m4a.
- It has not been tested on a real phone.

### How it is kept safe
- The speech library ([web/vendor](../web/vendor/README.md)) is served from this site, not a CDN. Each deploy downloads it from npm and refuses to publish if its checksum is not the one we pinned.
- It runs in a separate worker that is given audio samples and nothing else. It never sees keys, notes or transcripts.
- Each model is pinned to an exact version.
- Silence is cut out before the model sees it, because speech models tend to invent words when they hear nothing.
