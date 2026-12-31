# Web demo

**Live:** https://armaanmalhotra.github.io/meeting-notetaker/

The same note-taking flow as the iPhone app, in any modern browser, including Safari on iPhone. No account, no server.

**Use it like an app:** on iPhone, open the link in Safari, tap Share → *Add to Home Screen*. On Android or desktop Chrome, use *Install app*. It opens full-screen and loads offline (AI and transcription still need the internet).

Step-by-step instructions for non-developers: [docs/USER_GUIDE.md](../docs/USER_GUIDE.md).

## How it works
0. **Before the meeting (optional).**
   - **📅 From invite**: load the `.ics` attached to a meeting invite. Title, attendees (names only) and agenda fill in.
   - The **With** row lists who's in the meeting (editable, searchable, sent to the AI). Pick a **📁 folder** there too.
   - **👥 People** shows a brief for anyone you've met: last meeting, what they owe, open items, recent decisions, plus **Prep me with AI**.
1. **Record.** A consent reminder comes first (switch it off in Settings → Privacy), and a banner warns if the mic goes silent. A live transcript appears as people talk. Engines:
   - your browser's built-in speech recognition (free)
   - Deepgram (your key; adds speaker labels)
   - OpenAI transcription (your key)
   - or **▶ Try sample meeting ▾** to play one of 5 made-up meetings (team sync, lecture, customer check-in, 1:1, doctor visit) at 5× speed, with no microphone needed.
   - Already have a recording (Voice Memo, Zoom, phone call)? **⬆ Upload audio**, or drop the file on the page. It is turned into text on your own device, with no key; the first time, you choose a speech model to download. With a Deepgram key (adds speaker labels) or an OpenAI key, that service is used instead. Long files are split automatically.
   - Click a speaker label (e.g. "Speaker 2:") to rename that person everywhere.
   - ✎ on a line corrects it; **🔤 Fix a word** replaces a misheard word everywhere and can add it to **Words to get right** (Settings), which are sent as spelling hints to Deepgram (English) / OpenAI transcription and to the AI.
2. **Take rough notes** on the left while you listen.
   - Write a heading such as `## Budget` and press **⌘J** (Ctrl+J). The AI fills that section from what's been said so far.
   - Put your cursor on a line and press ⌘J to add detail under it.
   - AI-added lines are tinted. Edit one and it becomes yours.
3. **⏪ Catch me up** summarises the last few minutes if you zoned out.
4. **✨ Enhance** turns your notes plus the transcript into full notes, and names the meeting if you haven't:
   - Your headings become the structure, and every line you wrote is kept.
   - Your words are dark; AI additions are grey.
   - Each AI line has a timestamp chip. Hover to see the quote; click to hear that moment.
   - An orange **check** label marks an AI line with a number, date or owner found nowhere in the transcript or your notes.
   - 18 templates; "Auto" picks one from the title and the first 3 minutes.
5. **Work with the notes.**
   - Use **＋ More detail** on any line, or **✨ Fill more** on any heading.
   - **Ask** questions, or use one-tap recipes: follow-up email, action items, "what did I miss?", a summary for your manager.
   - Switch Ask to **All meetings** to ask across everything you've saved: "what did we decide about pricing?", all open action items, what happened this week.
   - **＋ Recipe** saves your own one-tap prompts; ☆ next to a question saves it as one.
   - **✅ Actions** collects action items from every meeting: tick off, filter by owner, jump to the moment, export.
6. **Keep your notes.**
   - **Share ▾**: copy for Slack, email, print / save as PDF, or Markdown with YAML front matter and `- [ ]` tasks (Obsidian-friendly).
   - Meetings are saved in this browser only (☰). Search ranks matches and shows snippets; filters `with:`, `in:`, `before:`, `after:`, `"phrase"`. Folder chips filter the list. A storage bar shows how full the browser's space is.
   - **⬇ Back up all** downloads every meeting as one file (no audio); **⬆ Restore** loads it in another browser or device.

## Who writes the notes
Nothing to set up: the default works on your device. Add a key only if you want a large AI model to write them.

| Provider | Notes |
|---|---|
| Anthropic (Claude) | Best results. Uses native citations: the transcript is sent as a citations-enabled document, so every AI line links to the exact moment. Default model: `claude-opus-5-5` |
| OpenAI | Press **Check key** to load your models. Citations come from numbered transcript lines |
| Google Gemini | Free tier available (Google may use free-tier data to improve its products). OpenAI-compatible path |
| xAI (Grok), Mistral, DeepSeek | OpenAI-compatible path |
| OpenRouter | Hundreds of models (Claude, GPT, Gemini, Llama…) with one key |
| Groq, Together AI, Cerebras | Fast open models (Llama, Qwen, …) |
| Other | Any OpenAI-compatible address: Ollama or LM Studio on your own computer (fully local, no key), Azure, Fireworks, Perplexity… For Ollama, start it with `OLLAMA_ORIGINS=*` so the browser may connect |
| **On this device** (default) | No key, no download, works offline. Rules pick out and tidy what was said (`js/instant.js`). Quotes rather than rewrites, so it is less polished than an AI model |

## Privacy and security
- The page is static files. Keys and notes stay in your browser and go **only** to the provider you pick. Nothing else on the page sends data anywhere, and the Content-Security-Policy blocks scripts from any other site. (Network requests are allowed to any `https://` address, or this computer, so that "Other" can reach any service you choose.)
- Keys are kept for the current tab only, unless you tick "Remember keys on this device" (then they're stored in `localStorage`).
  - Anything stored by a `*.github.io` page is readable by other pages on the same `username.github.io` origin. Don't tick "remember" on a shared computer.
- Chrome's built-in speech recognition sends audio to Google; Safari's goes to Apple. For no third party at all, use the iPhone app (on-device transcription).
- No CDN scripts, and no third-party code on the page where you paste a key. The one bundled library ([web/vendor](vendor/README.md)) turns speech into text in a separate worker that is only ever given audio.
- Speech models come from huggingface.co, once, after you agree. That request says which model, never anything about your recording. See [how on-device transcription works](../docs/ON_DEVICE.md).

## Develop
```bash
python3 -m http.server 8000          # from the repo root, then open http://localhost:8000/web/
python3 web/tools/run_tests.py       # browser tests in headless Chrome (needs Chrome)
python3 web/tools/build_data.py      # after editing prompt-lab/prompts or templates
```
- `js/postprocess.js` is a port of `prompt-lab/postprocess.py`. It is checked against the same parity vectors as the Swift version (`web/tests/parity.json`, generated by `prompt-lab/tools/make_parity_vectors.py`).
- Screenshot modes (`python3 web/tools/screenshot.py OUT.png "?demo=…" [390x844]`; phone sizes render at the exact width):
  - `?demo=enhanced`: sample meeting plus example notes.
  - `?demo=transcript`: sample transcript loaded.
  - `?demo=samples`: the sample menu open. `?demo=sample-doctor` (or `-lecture`, `-customer`, `-one_on_one`): that sample with its example notes.
  - `?demo=consent`, `?demo=actions`, `?demo=people`, `?demo=invite`, `?demo=search`, `?demo=edit`: the matching screen.
  - `tests/phone.html`: the app at iPhone width.
