# Overnight run 2026-12-21: progress log

Working copy: `~/Developer/meeting-notetaker`, branch `overnight-2026-12-21`. Nothing is pushed.
(The iCloud copy in Documents/…/Granola has a broken `.git` because iCloud offloaded it; see Decisions.)

Checks run before every commit: prompt-lab pytest, `web/tools/run_tests.py`, `web/tools/build_data.py` (data.js in sync), `ios/scripts/check-core.sh`, `ios/scripts/typecheck-app.sh`.

## Backlog (ranked)
_Filled in after Phase 1 research (docs/overnight/COMPETITOR_NOTES.md)._
1. A. Trust pass: XSS audit, provider retry/backoff, clear errors, long-meeting test

## In progress
- Phase 1 research (background agent) + A. trust pass

## Done
| Item | Commit |
|---|---|

## Blocked

## Decisions I made
- **Worked in a new clone at `~/Developer/meeting-notetaker`**, not the iCloud project folder. That folder's `.git` was offloaded by iCloud (disk 96% full) and git can't read it. The clone was made from the latest code (`bcdf7e1`, same as GitHub `main`).
- Created a local Python virtualenv in `prompt-lab/.venv` (git-ignored) from the existing `requirements.txt` to run the tests. No new dependencies.

## Needs the owner
