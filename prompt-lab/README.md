# Prompt lab: get the notes right before building the app

People who built Granola clones all say the same thing: **note quality is the product, not transcription.** This folder lets you test the "Enhance" step on real meetings in a few minutes. Enhance takes your rough notes plus the transcript and produces finished notes. You don't need an iPhone or Xcode.

## What it does
```
recording ──(Deepgram, optional)──► transcript ─┐
your rough notes ───────────────────────────────┼──► Claude ──► notes.html
template (1:1, lecture, sales…) ────────────────┘               (black = your lines, grey = AI,
                                                                  blue chips jump to the transcript)
```

## One-time setup (5 minutes)
In Terminal:
```bash
cd meeting-notetaker/prompt-lab
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m pytest -q          # should say "15 passed" (no API key needed)
```

**Connect Claude.** Pick one:
- **Browser sign-in (easiest):** install the Anthropic CLI (`brew install anthropic/tap/ant`, or ask Claude Code for the current install command), then run `ant auth login`. No key to copy.
- **API key:** create one at https://platform.claude.com (add ~$5 credit), then run `export ANTHROPIC_API_KEY=...` in the Terminal window you're using.

> ⚠️ If Claude Code ever warns that its own `/login` is expiring, run `/login` before continuing. Otherwise it may switch to this Console sign-in, and the conversation gets billed there.

Optional, for transcripts that label who said what: create a Deepgram account at https://deepgram.com ($200 free credit), then run `export DEEPGRAM_API_KEY=...`.

Optional: copy `profile.example.json` to `profile.json` and put in your name, role and company. Granola personalises notes this way too.

## Try it on the demo meeting
```bash
source .venv/bin/activate
python enhance.py --transcript samples/demo_meeting.txt --notes samples/demo_notes_sparse.md \
    --title "Launch planning sync" --date 2026-12-15
```
Then open the `notes.html` it prints the path to. Try `samples/demo_notes_plan.md`, or no `--notes` at all, and compare the results.

## Use your own meeting
1. Record it on your phone with Voice Memos, **with everyone's consent**, and AirDrop it to your Mac.
2. Type the rough notes you took into a text file, e.g. `my_notes.md`.
3. Run:
   ```bash
   python enhance.py --audio ~/Desktop/meeting.m4a --notes my_notes.md --title "Weekly sync" --date 2026-12-18
   ```
   If you already have a transcript, use `--transcript file.txt` instead. Lines like `[00:01:02] Name: text` work best.

Useful options:
- `--template lecture`. The choices are: general, one_on_one, standup, customer_discovery, sales_call, team_sync, hiring_interview, lecture. By default the template is picked from the title.
- `--effort low|medium|high`: how hard Claude thinks.
- `--model claude-sonnet-5-5`: try a cheaper model.
- `--dry-run`: shows exactly what would be sent, without sending it.

## Measure quality (the eval)
```bash
python eval/run_eval.py                    # every case × every notes variant, graded by an AI judge
python eval/run_eval.py --skip-judge       # automatic checks only
python eval/fetch_qmsum.py --n 5           # add 5 real public meetings as extra cases
```
Results go to `out/eval-…/results.md`. See [eval/RUBRIC.md](eval/RUBRIC.md) for what's scored and how to grow the case set to 30–50 meetings.

**The loop:**
1. Edit `prompts/enhance_system.md` or a template.
2. Run `run_eval.py --label v2`.
3. Compare the scores with the previous run, and read the notes yourself.
4. Keep the change only if both get better.

## Files
| File | What it does |
|---|---|
| `prompts/enhance_system.md` | **The prompt.** This is the most important file. |
| `templates/*.json` | 8 note templates (sections + why they matter) |
| `enhance.py` | Command-line tool: transcript + notes + template → notes |
| `transcribe.py` | Audio → transcript with speaker labels (Deepgram) |
| `prompting.py` | Builds the Claude request (transcript as a citable document, cached) |
| `postprocess.py` | Guarantees your lines survive, fixes the black/grey tags, maps citations to timestamps |
| `eval/` | Judge, test cases, rubric, public-dataset fetcher |

**Costs:** one hour-long meeting on Claude Opus 5.5 costs roughly 5–20¢. Deepgram costs about 26¢ per hour of audio. **Privacy:** audio goes to Deepgram and text goes to Anthropic. Only use recordings people agreed to.

The iPhone app will run the same prompt and post-processing, ported to Swift. That's why these files are the source of truth.
