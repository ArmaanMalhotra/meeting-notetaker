# Proposed Enhance prompt variants (not live)

These are **suggestions**, not the prompt the app uses. The live prompt is `../enhance_system.md`
(also copied into the web demo and the iPhone app). Each file below is the live prompt with **one** focused
change, so an eval can tell whether that change helps.

| File | What changes | Why | Risk |
|---|---|---|---|
| `enhance_tldr_first.md` | Adds a `## TL;DR` section first (≤3 cited lines: decisions, commitments, the key number) | "Summaries too long or generic; people want the TL;DR first" (`docs/overnight/COMPETITOR_NOTES.md`, item 8); it's also what gets pasted into Slack | One more section to get right; TL;DR lines repeat details that also appear below |
| `enhance_strict_owners_dates.md` | Action items need a clear "I'll…" or an accepted request; no guessed deadlines; vague times never become dates; generic speaker labels → "Owner unclear"; decisions that get reopened are recorded where they ended | Wrong owners and invented dates go straight into to-do lists; one published test found 3 of 11 action items with the wrong owner and 2 with invented dates (COMPETITOR_NOTES, item 3). The "check" flag catches some; this tries to stop them at the source | May drop real but implicit commitments ("sure, on it") |
| `enhance_shorter.md` | Length budget: ~1 AI line per 3 minutes, ≤5 per section, ≤15 words per line, priority order | "Too long or generic" is a recurring complaint about AI notes (COMPETITOR_NOTES, item 8); long notes bury decisions | May drop useful detail in dense meetings |

## How to try one (needs your Anthropic API key)

From `prompt-lab/`:

```bash
# One meeting, side by side with the live prompt
python enhance.py --transcript samples/demo_meeting.txt --notes samples/demo_notes_sparse.md \
  --title "Launch planning sync" --date 2026-12-15 --system-prompt prompts/proposed/enhance_shorter.md

# The eval set: run the live prompt and a variant, then compare results.md
python eval/run_eval.py --label live
python eval/run_eval.py --label shorter --system-prompt prompts/proposed/enhance_shorter.md
```

Look at: faithfulness and owners/dates scores (should not drop), conciseness (should rise for "shorter"),
`ai_uncited` and `ai_unsupported` counts (should not rise).

## How to adopt one

If a variant wins on the eval, copy its change into `../enhance_system.md`, then run
`ios/scripts/sync-prompts.sh` and `python3 web/tools/build_data.py` so the app and web demo get it, and run
all the checks listed in `CLAUDE.md`. Keep the variants small so they can be combined one at a time.
