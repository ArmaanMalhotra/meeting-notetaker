# Changelog

Plain-English list of what changed. Newest first.

## 2027-01-01

- **Delete part of a transcript, with its sound.** ••• → Delete part of the transcript. It also goes from the notes and their earlier versions, to-dos, answers in Ask and later backups, and the recording is silent there. You see what will go first, and have 30 seconds to undo it.
- **Fixed: a private line you typed could go out with a shared note.** The lines you typed are now left out of everything that leaves the app (link, file, copy, Slack, email, print, Markdown, and what you copy or save from Action items, a person's brief or an answer in Ask) unless you tick “Include the lines I typed”, and the send box says exactly what goes. A line you delete from My notes now leaves the full notes too, with their earlier versions. If you had changed it there, it asks. Links and files you already sent can't be changed.
- **A line you delete from My notes is gone everywhere within a second**: from the full notes and their earlier versions, answers in Ask, and later backups, without opening the full notes first. Earlier versions also kept a hidden copy of My notes inside each note; that copy is removed the next time you open the app. ⌘Z still brings the line back while you're typing.
- Examples no longer pile up: there is one note per example, marked “Example”, and none if you leave early.
- A backup too big for your browser now restores the newest notes that fit, and says how many are still in the file. It used to say the file wasn't a backup.
- Opening a shared link you already saved says so and opens your copy.
- **Ask no longer says “couldn't find that” about a word that was said.** It gives the closest thing said, with a warning, or tells you where the word comes up.
- The notes now keep or count every date, amount and time that was said. “Let us cancel…” counts as a decision, and “Nine is too early, can we say 10:30?” changes the time.
- **Before you meet someone again**, a new note with their name on it says when you last met and how much is still open. One tap shows the rest.
- Recordings play at up to 2×, and the transcript follows along.
- **Who's talking, worked out on your device.** For a recording of several people, the transcript offers to label the voices (on a computer, 15 MB, once). Lines it isn't sure about get no name and ask you. In a test on four recorded meetings, 95% of the moments in labelled lines had the right person. [The details, and where it goes wrong](docs/ON_DEVICE.md#who-is-talking).
- A test now checks that the workers running third-party code really can't reach the network once their model has loaded.
- The [README](README.md) opens with a short clip of the app and says plainly what it can't do.
- **Less on the page until you need it.** Settings starts with one choice, this device or an AI service, and only then asks about keys. The layout of the notes moved to the ••• menu, and "Fill from an invite" to the new note it fills. People appears once there are two of them.
- **Uploads are checked before anything downloads**, so a file that can't be read no longer costs you an 88 MB model or an empty note.
- Titles the app makes up name the subject ("Pilot launch"), or keep the date when nothing stands out. People shows when you meet someone next, and no longer counts a future meeting as the last one.
- The backup reminder ignores examples, and comes back a week after a backup if anything has changed. A silent microphone is mentioned once, without covering the live words.
- **Ask shows fewer wrong lines.** It now says "I couldn't find that" unless a line is clearly the answer. On 120 new questions, wrong lines fell from 35% to 17% with the small search model and from 38% to 21% without it. The cost: it also misses more that was said. [All the numbers](docs/ON_DEVICE.md#ask), and a bigger model we tested and left out.
- **Notes leave less out, and say what they left.** Open questions get their own heading even when the template has none, and corrections ("the 14th, not the 7th") and figures written as words count for more. If a line with a number, a date or something left open still isn't in the notes, the page says how many and shows them.
- **Invites from another time zone show the right time**, including ones from Outlook. A zone that isn't recognised is named beside the time.
- **Watch an example plays one straight away.** The others are offered at the end.
- When it's clear from the conversation who a speaker is, the transcript uses the same name as the notes. Tap a name to change it.
- "15,000, not ten" is no longer written "15,000, not 10".

- **Fixed four ways to lose notes.**
  - A damaged note in a restored backup could hide every note. Damaged notes are now mended and listed, including any already in your browser, so notes that had disappeared this way come back. The original text is kept aside.
  - With the same note open in two tabs, typing in one could erase the transcript and notes made in the other. Each tab now picks up the other's changes, and lines typed in both are kept.
  - Clearing all the text in a note wasn't saved, so the old text came back.
  - A new note with only a title or people wasn't saved.

- **Send a note as a link or a file.** The link carries the whole note inside it, so there is no account and nothing is uploaded. You see exactly what will be sent first, and the transcript and recording stay out unless you tick them. Anyone with the link can read it, and it can't be taken back.
- The line you can say before recording mentions AI only when an AI service will write the notes.
- Example notes open at once even when the browser's storage is stuck.

## 2026-12-31

- **Type straight into the full notes.** Change a line, add one with Enter, undo with ⌘Z. What you type is yours and is kept when the notes are written again.
- **Deleting a note no longer asks.** It offers Undo instead, and brings the audio back too.
- A [five-minute phone test](docs/PHONE_TEST.md) anyone can do.
- **Live transcript on your own device.** Choose it in Settings or in the reminder before you record. Nothing you say leaves the browser. It is also what Firefox now uses.
- **Record both sides of a call.** The headset button (Chrome and Edge on a computer) also records the sound of your call. Your lines are marked “Me”, theirs “Them”.
- **No words picked up? Nothing is lost.** The recording is saved, and one button turns it into text on your device.
- Fixed: on phones the Cancel button in the recording reminder was cut off.
- **Ask no longer downloads anything by itself.** It answers straight away and asks once whether you want the 31 MB search model.
- **Notes put what holds now first.** When a date, dose or price is changed during the meeting, the current one leads and the old one is crossed out beneath it. Changes said casually are still often missed; [how often](docs/ON_DEVICE.md).
- **Notes read less like quotes.** Without a key, lines are now shortened and name who said them (“Priya leans 6.99”). Every rewrite is checked so no number, name or “not” changes.
- **Ask was rebuilt.** It could answer “What did we decide about pricing?” with a line about crash rates. It now looks for what the question is about, says when something is still open, leads with what holds now when a fact was changed later, warns when it isn't sure, and says so when nobody mentioned it. The first question downloads a small search model (31 MB, once, optional) that finds answers worded differently from the question. On 117 questions kept aside for testing, right answers went from 39% to 56% and wrong lines from 37% to 27%. It still gets things wrong: [how it was measured](docs/ON_DEVICE.md#ask).
- Fixed: in a visit to the vet, the dog's name could be given to a speaker.
- A check in Safari's engine at iPhone size now runs on every change.
- **Skip to the notes.** An example no longer has to play to the end: one button takes you straight to its finished notes.
- **A calmer app, built around the note.** The link now opens on a home page: one **New note** button, your notes by day, search, and a bar to ask about all of them. A note is a blank page with a single bar for Record, the transcript and Ask. Settings, sharing and tools stay out of the way until they're useful.
- **Notes write themselves when you press Stop** (with an AI provider, it still waits for you to press the button, because that sends your transcript to them).
- While recording, the last words heard show above the bar. You can go home and come back without stopping.
- Every note has its own address, so Back and reload work. ⌘K searches.
- On phones the page you write on now fills the screen; the transcript slides up when you want it.
- The recording reminder is a full dialog the first time and a single line after that. It now also says that Chrome's speech recognition uses Google's servers.
- **No key needed.** Enhance, Ask, Catch me up, Fill section and titles now work the moment you open the link. Your notes and the transcript are organised on your own device by plain rules (`web/js/instant.js`), in well under a second, with nothing sent anywhere. It picks out and tidies what was said rather than rewriting it, and the notes say so. An AI key is now an optional upgrade in Settings.
- **Uploaded recordings need no key either.** They are turned into text on your own device and never leave it. The first time, you pick a speech model to download (52 to 385 MB); after that it works offline. Lines appear as they're recognised, and you can keep typing. How it was chosen and how accurate it is: [docs/ON_DEVICE.md](docs/ON_DEVICE.md).
- The no-key engine spots notes that disagree with the transcript, marks a medicine or dose that was changed later, leaves jobs nobody took without an owner, and ignores instructions planted in the transcript.
- Sample meetings now show what the app really produces, not prepared notes.

## 2026-12-22

- Added a three-question lecture exercise with timestamped evidence, a shareable prompt and a [workshop guide](docs/WORKSHOP.md).
- Limited service worker cache cleanup to this app’s own caches.

## 2026-12-21

### Web demo
- **⚡ Copy short version** (Share menu): just what was decided, the to-dos and what's still open, for people who won't read full notes. No AI needed.
- Fixed: an AI line could take over one of your notes before the line that really was yours (e.g. a risk mentioning "Marcus" and "Android fix"), showing it dark. Same fix in the iPhone app.
- **5 sample meetings** to try without a key: team sync, econ lecture (a student tries to trick the AI), customer check-in, a 1:1 where your notes disagree with what was said, and a doctor visit. Each has prepared example notes.
- Fixed: one short note (like `## Opportunity cost`) no longer makes every AI line that repeats its words show as yours. Each line you typed claims one line of the notes. Same fix in the iPhone app.
- Fixed: action items under combined headings like "Recommendation & next steps" (hiring) or "Next appointment & to-dos" (doctor visit) were missed. Same fix in the iPhone app.
- **Recording-consent reminder** before each real recording, with a line you can copy and say. Turn it off in Settings → Privacy.
- **Silent-mic warning** if the microphone goes quiet for 15 seconds, or no words arrive for 90 seconds, while recording.
- **✅ Action items across all meetings**: owners and due dates, tick off, filter by person, jump to the moment it was said, export as a checklist.
- **👥 People pages**: everyone from your meetings (speakers, attendees, owners) with a pre-meeting brief: last time you met, what they owe, open items, recent decisions. "Prep me with AI" asks only about meetings with that person.
- **📅 Start from a calendar invite (.ics)**: title, attendees (names only, never emails) and the agenda as your notes. Files with many events open a picker.
- **"With" row** on every meeting: attendees are editable, searchable, and sent to the AI.
- **📁 Folders** and **ranked search** with highlighted snippets (tap one to jump to that moment). Filters: `with:`, `in:`, `before:`, `after:`, `"exact phrase"`.
- **Storage meter** in the library, plus a warning before browser storage fills up.
- **Share menu**: copy for Slack, start an email, print or save as PDF, or download Markdown (with YAML front matter and `- [ ]` tasks for Obsidian).
- **Your own recipes** in Ask: save prompts you use often, or ☆ a question you just asked.
- **"Words to get right"** (Settings): names and jargon sent as hints to Deepgram (English) or OpenAI transcription, and to the AI as correct spellings.
- **Correct the transcript**: ✎ edits a line in place; 🔤 *Fix a word* replaces a misheard word everywhere and can remember the spelling.
- **"check" flag** on AI lines that mention a number, date or owner found nowhere in the transcript or your notes. Dates the AI correctly worked out from "Friday" or "tomorrow" aren't flagged.
- **Sturdier AI calls**: automatic retries for brief outages and rate limits (never for "out of credit"), and plain-English errors for "meeting too long for this model" and "Claude is overloaded".
- **Phones and screen readers**: checked at iPhone width (390 px); every control has a readable name.
- Tests: about 500 browser checks, including tests that hostile text in notes, transcripts or AI answers never runs as code.

### Note quality (all platforms)
- **18 templates** (was 8): project kickoff, brainstorm, retro, investor pitch, board meeting, coffee chat, seminar, interview/podcast, customer check-in / QBR, appointment (doctor, advisor…).
- **Auto-pick** uses the title and the first 3 minutes of conversation, with the same rules in Python, the web demo and the iPhone app.
- **Invented-details check** in Python, JavaScript and Swift, kept identical by shared test vectors.

### prompt-lab
- Three **proposed** Enhance prompt variants (TL;DR first, stricter owners and dates, shorter), not switched on. See `prompt-lab/prompts/proposed/README.md`.
- `--system-prompt` to try a variant, `--vocab` for spellings.
- Eval: 4 new hand-written tricky cases, free automatic checks (phrases that must / mustn't appear, length, unsupported details), and an offline test of the whole eval runner.

### iPhone app (logic only; **untested on a device**)
- 18 templates with the new auto-pick.
- "check" label on AI lines with unsupported details, including the resolved-date rule.

## 2026-12-20
- Web demo: any AI provider (Claude, ChatGPT, Gemini, Grok, Mistral, DeepSeek, OpenRouter, Groq, Together, Cerebras, or any OpenAI-compatible address such as Ollama).
- Web demo: Ask across all meetings; rename speakers; auto-title; library search; backup and restore; install as an app; upload recordings to transcribe.
- Web demo: live transcript, bring-your-own-key AI notes, fill a section (⌘J) and add detail.
- First version: iPhone app code (SwiftUI), prompt lab, research and setup docs.
