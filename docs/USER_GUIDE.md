# User guide (web demo)

Open **https://armaanmalhotra.github.io/meeting-notetaker/** in Chrome, Edge or Safari. Nothing to install, no account.
Everything you save stays in this browser on this device.

## 1. Try it in one minute (no key needed)
1. Press **▶ Try sample meeting ▾** and pick one: a team meeting, an econ lecture (where a student tries to trick the AI), a customer check-in, a 1:1 where your notes disagree with what was said, or a doctor visit. All are made up. It plays at 5× speed.
2. Type a few rough notes on the left while it plays, e.g. `budget?` or `## Hiring plan`.
3. Press **✨ Enhance**. Your lines stay dark; what the AI added is grey, and each grey line has a timestamp like `0:32`. Hover it to see the quote; click it to jump there.

Notes for the samples are made on your own device, the same way your own meetings are. No key needed.

## 2. Set up a real AI (once)
**⚙︎ Settings → AI for notes.** Pick a provider and paste its key:
- **Claude** (Anthropic) gives the best notes and exact citations.
- **Gemini** has a free tier.
- **ChatGPT**, Grok, Mistral, DeepSeek, OpenRouter and others work too, or **Other** for Ollama on your own computer.

The key goes only to that company, straight from your browser. It's forgotten when you close the tab unless you tick *Remember keys on this device*.

**About you** (optional): your role and company help the AI decide what matters. **Words to get right**: names and jargon it should spell correctly, e.g. `Priya Shah, Kubernetes, OKRs`.

## 3. Before a meeting
- **📅 From invite**: pick the `.ics` file attached to the meeting-invite email. The title, who's coming, and the agenda fill in. The AI later tells you which agenda items were covered and which weren't.
- Or type a title and fill in the **With** row (who's in the meeting).
- **👥 People → a name** shows a brief: last time you met, what they owe you, open items, recent decisions. **Prep me with AI** writes a short prep from those meetings only.
- Pick a **📁 folder** in the With row if you like (e.g. *Lectures*, *Clients*).

## 4. During the meeting
1. Press **● Record**. A reminder asks you to tell people you're taking AI notes (you can switch it off in Settings → Privacy). Recording laws differ by place: in some, everyone must agree.
2. Take rough notes. Tips:
   - Write a heading like `## Budget` and press **⌘J** (Ctrl+J on Windows) to fill it from what's been said.
   - Zoned out? **⏪ Catch me up** summarises the last few minutes.
3. A yellow banner appears if your microphone seems silent. Check the mic and your browser's permissions.

The free transcript uses your browser's speech recognition (Chrome sends audio to Google, Safari to Apple). For speaker labels, add a **Deepgram** key in Settings.

## 5. After the meeting
- **✨ Enhance** writes the notes. The template menu next to it picks a style automatically (stand-up, 1:1, lecture, sales call, appointment…); change it if it guessed wrong.
- An orange **check** label means the AI mentioned a number, date or name that isn't in the transcript or your notes. Double-check those lines.
- **Fix mistakes**: tap ✎ on a transcript line to correct it, or **🔤 Fix a word** to replace a misheard name everywhere. Click a speaker label (e.g. "Speaker 2:") to rename that person everywhere.
- **Ask** questions about this meeting, or switch to **All meetings**. Recipes are one-tap questions; **＋ Recipe** saves your own, and ☆ saves a question you just asked.
- **Share ▾**: copy a short version (decisions, to-dos, open questions), copy for Slack, start an email, print / save as PDF, or download Markdown (works with Obsidian).
- Already have a recording? **⬆ Upload audio**. It is turned into text on your own device, no key needed. The first time, you pick a speech model to download (52 to 385 MB, kept for next time). Add a Deepgram key if you want speaker names.

## 6. Find things later
- **☰** opens your meetings. Search any word. Results show the matching lines; tap one to jump to that moment.
- Search filters: `with:priya`, `in:lectures`, `after:2026-12-01`, `before:2027-01-01`, `"exact words"`.
- Folder chips at the top filter the list. Click the selected folder again to rename or remove it.
- **✅ Actions** lists action items from every meeting. Tick them off, filter by person, or export a checklist.

## 7. Keep your notes safe
- Notes live in this browser only. Clearing site data deletes them.
- **☰ → ⬇ Back up all** downloads everything (not audio) as one file. **⬆ Restore** loads it on another device.
- The storage bar at the bottom of ☰ shows how full the browser's space is. It warns you before it fills up.

## 8. Use it like an app
On iPhone: open the site in Safari → Share → *Add to Home Screen*. On Android or desktop Chrome: menu → *Install app*.
It opens full-screen and loads without internet (AI and transcription still need it).
