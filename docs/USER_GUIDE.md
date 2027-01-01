# User guide

Open **https://armaanmalhotra.github.io/meeting-notetaker/** in Chrome, Edge or Safari. Nothing to install, no account, no key.
Everything you save stays in this browser on this device.

## 1. Try it in one minute
Press **Watch an example**. A made-up team meeting plays at 5× speed with a few rough notes already typed. When it ends, the full notes appear, with other examples (a lecture, a doctor's visit) at the bottom. In a hurry? **Skip to the notes** takes you straight there.

## 2. Take notes in a meeting
1. **New note**, then type whatever you'd normally jot down.
2. **Record**. The first time, a reminder asks you to tell people. In some places everyone must agree before you record.
3. While it records, the last words heard show above the bar. Tap them to open the whole transcript.
   - Write a heading like `## Budget` and press **⌘J** (Ctrl+J on Windows) to fill it from what's been said.
   - Open the transcript and press **Catch me up** for the last few minutes.
   - Going back to the home page doesn't stop the recording. The timer in the bar takes you back.
4. **Stop**. The full notes write themselves.

If your microphone seems silent, a yellow banner says so. If no words were picked up, the recording is still saved: press **Turn it into text** to make the words on your own device.

**On a call?** In Chrome or Edge on a computer, press the headset next to **Record**. Your browser asks what to share: pick the tab with your call and switch on its sound. Your words are marked “Me” and the others' “Them”. Use headphones if you can. Tell everyone you're recording.

**Already have a recording?** Choose **Upload a recording** on the home page, or drop the file on the page. It is turned into text on your own device. The first time, you pick a speech model to download (52 to 385 MB, kept for next time).

**Have a calendar invite?** On a new note, choose **Fill from an invite** and pick the `.ics` file from the email. The title, people and agenda fill in.

## 3. Read and fix the full notes
- Your own lines stand out. Grey lines come from the conversation, and each has a time like `0:32`: hover to see the quote, tap to jump there and hear it.
- **Type in any line to change it.** Enter starts a new line, emptying a line removes it, and ⌘Z (Ctrl+Z) undoes. Lines you touch become yours, and writing the notes again keeps them.
- **My notes / Full notes** at the top switches between what you typed and the full page. If you add to your notes later, press **Update full notes**.
- The layout (stand-up, 1:1, lecture, appointment…) is picked for you. Change it in the row under the title.
- Hover a line (or tap it on a phone) for **More detail**.
- An orange **check** label marks a line with a number, date or name that isn't in the transcript or your notes.
- To correct the transcript, press ✎ on a line. **••• → Fix a misheard word** replaces a name everywhere. Click a speaker label to rename that person.
- **Said something that shouldn't be kept?** **••• → Delete part of the transcript…**, tap the first and last line, and press **Delete**. The words go from the transcript, the full notes and their earlier versions, to-dos and answers in Ask, and that stretch of the recording becomes silence. Up to a few seconds beside it can go too, because line times aren't exact. Lines you typed yourself are shown, and go only if you tick them. You have 30 seconds to undo it, then it's gone. It can't reach backups you already made, notes you already shared, a file you uploaded, or what an AI or speech service was sent.
- Several people in one recording? On a computer, open the transcript and choose **Label who's talking**. It works on your device and goes by sound, so check it: tap a name to give a line to someone else, or to change the name everywhere. Lines marked **Who?** weren't clear.
- **Share → Send as a link or file** shows exactly what the other person will see, then copies a link or saves a web page they can open without an account. The note travels inside the link itself, so nothing is uploaded. **Anyone who gets the link can read it, and you can't take it back or change it later.** The transcript is left out unless you tick it; a recording only fits in the file. Long notes are too big for a link and go as a file. A link someone sends you is only saved if you press Save.
- **Share** also copies a short version, copies for Slack, starts an email, makes a PDF or downloads Markdown.
- **The lines you typed stay with you** in all of these, unless you tick **Include the lines I typed** in the Share menu or the send box. The same goes for what you copy or save from Action items, a person's brief or an answer in Ask. Delete a line from My notes and it leaves the full notes too.

## 4. Ask
The bar at the bottom answers from the note you're in. On the home page it answers from all your notes. The buttons above it are common questions, and **New shortcut** saves your own.

Answers are quotes from the conversation, with the time they were said. Ask tells you when something was left open and when it found nothing. It can pick the wrong line, so read the quote. After the first answer it asks whether to download a small search model (31 MB, once), which makes it better at finding things. Say no and it keeps working as it is.

## 5. Find things later
- **Search** on the home page finds any word and shows the matching lines. You can also use `with:priya`, `in:lectures`, `after:2026-12-01`, `before:2027-01-01` or `"exact words"`. ⌘K jumps to it.
- Put notes in folders from the row under the title. Click a selected folder on the home page to rename or remove it.
- **Action items** gathers the jobs from every meeting. Tick them off, filter by person, or add them to your calendar.
- **People** shows, for each person, when you last met, what they owe and what's still open.

## 6. Smoother notes with an AI model (optional)
Without a key, notes are put together on your device by picking out what people said. A large AI model rewords and condenses better. In **Settings → AI for notes**, pick a provider and paste its key:
- **Claude** (Anthropic) links its lines to exact quotes.
- **Gemini** has a free tier.
- ChatGPT, Grok, Mistral, DeepSeek, OpenRouter and others work too, or **Other** for a model on your own computer.

Your notes and transcript then go to that company, straight from your browser, each time you press **Write full notes** or ask something. The key is forgotten when you close the tab unless you tick *Remember keys on this device*.

The free live transcript uses your browser's speech recognition (Chrome sends audio to Google, Safari may send it to Apple). To keep the sound on your device, choose **Settings → Live transcript → On this device**. It downloads a speech model once; words then appear a few seconds after each pause. For speaker names while you record, add a **Deepgram** key.

## 7. Keep your notes safe
Notes live in this browser only, so clearing its data deletes them. **Settings → Back up all notes** saves everything except audio as one file. **Restore a backup** loads it here or on another device.

## 8. Use it like an app
On iPhone: open the site in Safari, tap Share, then *Add to Home Screen*. In Chrome: menu, then *Install app*. It opens without internet; the live transcript still needs a connection.
