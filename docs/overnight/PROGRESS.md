# Overnight run 2026-12-21: progress log

Working copy: `~/Developer/meeting-notetaker`, branch `overnight-2026-12-21`. Nothing is pushed.
(The iCloud copy in Documents/…/Granola has a broken `.git` because iCloud offloaded it; see Decisions.)

Checks run before every commit: prompt-lab pytest, `web/tools/run_tests.py`, `web/tools/build_data.py` (data.js in sync), `ios/scripts/check-core.sh`, `ios/scripts/typecheck-app.sh`.

## Backlog (ranked)
Score = value to a notetaker × buildable + testable here tonight × low risk. (W = web, B = note quality, D = iOS logic, E = docs)
1. ~~W: consent reminder + silent-mic warning~~ (done)
2. ~~W: Action items across meetings~~ (done)
3. ~~B: flag invented dates/owners~~ (done)
4. ~~W: share formats~~ (done)
5. ~~W: Custom recipes~~ (done)
6. ~~W: People pages + brief~~ (done)
7. ~~W: .ics import~~ (done)
8. ~~W: Folders + search filters + ranked snippets + storage meter~~ (done; tags skipped)
9. ~~B: Templates + proposed prompt variants~~ (done; sales already had BANT, so added customer check-in + appointment)
10. ~~B: eval cases, rubric, offline test~~ (done)
11. ~~W: Personal vocabulary~~ (done)
12. ~~W: Inline transcript editing~~ (done)
13. ~~W: 390 px layout + accessibility pass~~ (done). Command palette + more samples moved to the end of the backlog (lower value)
14. ~~D: Port action items to NotepadCore with shared vectors~~ (done). Export formats / recipes skipped: no iPhone screen to use them yet, and screens can't be tested without a device
15. ~~E: README, web/README, CHANGELOG, USER_GUIDE~~ (done; morning report kept current)
16. ~~W: backup reminder~~ (done)
17. ~~W: action items → calendar (.ics)~~ (done)
19. ~~W: command palette (⌘K)~~ (dropped: every action already has a visible button or shortcut; a palette adds UI to maintain for little gain)
20. ~~W: "short version" share (competitor want #8, TL;DR)~~ (done)
21. ~~E: refresh the competitor feature matrix's web column~~ (done)

## In progress
- (none)

## Done
| Item | Commit |
|---|---|
| Progress log | 5bdce15 |
| A. Trust pass: retry/backoff, clear errors, XSS + CSP tests, 2.5-hour meeting test | 07d8755 |
| B. 8 new templates + auto-pick from title and first 3 minutes (Py/JS/Swift parity vectors) | c1bb220 |
| Phase 1 research → COMPETITOR_NOTES.md (+ research_raw.md) | b56f633 |
| W1. Consent reminder + silent-mic / no-words warning; screenshot tool | 3adea5b |
| W2. Action items across meetings (drawer, owner/due parsing, tick off, filter, export, jump to moment) | 789dd63 |
| W4. Share menu: Slack / email / print-PDF; Markdown with YAML front matter + tasks | 0a69997 |
| W5. Custom recipes (save/edit/delete, scope, ☆ from a question, in backups) | 3e9192d |
| W6. People pages + pre-meeting brief (no-AI brief, Prep with AI); test-runner flake fix | 1e5165b |
| W7. Calendar invite (.ics) import + editable attendees sent to the AI | 8746d6c |
| W8. Folders, ranked search with snippets + filters, storage meter | acb2bca |
| B4. Templates: customer check-in / QBR, appointment (doctor, advisor) | 606eaf1 |
| B5. Fix: dates the AI resolved from "Friday" were wrongly flagged "check" (Py/JS/Swift + parity) | 713c78e |
| B6. Proposed prompt variants (TL;DR first, strict owners/dates, shorter) + --system-prompt | 6609df2 |
| B7. Eval: 4 adversarial cases, phrase/length/unsupported checks, offline runner test | 12e6713 |
| W9. Personal vocabulary → Deepgram keyterms / OpenAI prompt / AI spellings | 6e0d884, 3933993 |
| W10. Correct the transcript: edit a line, fix a word everywhere (+ remember spelling) | 336c0bd |
| W11. Phone layout (true 390 px screenshots) + accessibility names + a11y test | 141bd77 |
| E1. Docs: USER_GUIDE, CHANGELOG, READMEs | 56468bf |
| D1. Fix "Nothing noted." becoming an action item; Swift port of action items + shared vectors (untested on device) | 56d3fd3 |
| W12. Backup reminder (library notice + one toast per session) | c9eec3d |
| W13. Action items → calendar file with resolved due dates | 606bd6d |
| W16. ⚡ Copy short version (decided / to do / still open); fix: an earlier [ai] line stole a [noted] line's note (all 3 ports) | 340e721 |
| E2. Competitor matrix web column refreshed | 61290dd |
| W15. 5 sample meetings with example notes; fix: one note claimed many AI lines ("dark" wrongly); fix: tasks under "X & next steps" headings missed (all 3 ports) | 9239871 |
| W14. Re-enhance keeps the last 3 versions ("↶ Earlier version"); mock hint no longer a task | 018022d |
| B3. "check" flag for invented numbers/dates/owners; Py/JS/Swift parity + vectors; iOS label (untested on device) | d87fdf3 |

## Blocked
- (none)

## Decisions I made
- **XSS audit result:** the web app already builds every element with `createElement`/text nodes (never innerHTML), and the CSP blocks inline scripts, so I found no hole. I added tests that lock this in rather than changing the renderer.
- **Retries:** AI requests retry 3 times (1 s, 3 s, 8 s) on rate limits, overloads, 5xx and dropped connections. Out-of-credit errors are not retried. Only the request is retried, never a half-read answer.
- **Not moving web storage to IndexedDB tonight:** headless Chrome's IndexedDB never answers, so a migration couldn't be tested here, and a bad migration could lose notes. Will add a storage meter + warning instead.
- **Template auto-pick ties break alphabetically** (was: different orders per platform). Removed "seminar" from Lecture's hints (now its own template), added "professor/midterm/homework".
- **Worked in a new clone at `~/Developer/meeting-notetaker`**, not the iCloud project folder. That folder's `.git` was offloaded by iCloud (disk 96% full) and git can't read it. The clone was made from the latest code (`bcdf7e1`, same as GitHub `main`).
- **People are matched by name only** (case-insensitive). "Speaker 1", "Me", "Owner unclear" are never people. Two different Alexes would merge; there is no "split" yet.
- **.ics time zones:** times with a TZID are read as your local time (a full time-zone table would be a dependency). Right for invites in your own zone; an invite from another zone may show the wrong hour, but the date and names are still right.
- **Attendee emails are never stored**, only names (privacy; nothing here needs them).
- **Agenda from an invite goes into "My notes" as `## Agenda`**, so the AI reports what was covered and lists the rest under "Not covered" (existing prompt rule).
- **Folders, not tags:** one folder per meeting (like Granola). Tags would add a second way to organise with little extra value now that search has `with:`, `in:` and date filters.
- **Storage meter counts characters in localStorage** against ~5 million (the usual browser limit). Audio recordings live elsewhere (IndexedDB) and aren't counted.
- **Resolved dates:** a day+month in an AI line is accepted when it is the real date of a weekday (or today/tomorrow/yesterday) said in the meeting, from 2 weeks before to 6 weeks after the meeting. Found because the live prompt *asks* for absolute dates, so nearly every action item would have been flagged.
- **Appointment template never adds advice**: its purpose line tells the AI to copy doses and numbers exactly and add no interpretation.
- **Deepgram keyterms only for English** (verified the `keyterm` parameter and 500-token limit in Deepgram's docs). Nova-3 supports keyterms in many languages but not all; sending them for an unsupported one could break transcription.
- **Transcript lines can be corrected but not deleted**: AI-note citations point at lines by position, so deleting one would make later timestamps point at the wrong line.
- **Due-date rules for the calendar export:** "Friday" = the next Friday after the meeting; "next Friday" = the one in the following week; "Dec 21" uses the meeting's year (rolls to next year if it's long past). "12/21" is skipped (US vs. European order is ambiguous), as are vague phrases. Events are all-day and marked "free", so they don't block your calendar.
- **Backup reminder:** after 3+ changed meetings and a week since the last backup (or never). One toast per session at most.
- **Keep 3 earlier versions** of enhanced notes per meeting (found while looking at samples: re-enhancing silently threw away notes). Cost: more browser storage; the storage meter covers it.
- Created a local Python virtualenv in `prompt-lab/.venv` (git-ignored) from the existing `requirements.txt` to run the tests. No new dependencies.

- **One note claims one line.** Found via the lecture sample: a short note like "Opportunity cost" made every AI line repeating those words show as the user's (dark). Now each typed line claims at most one AI line; lines the AI itself tagged [noted] still match freely. Changed in Python, JS and Swift together; no existing parity vector changed.
- **Combined headings count as action sections** ("Recommendation & next steps", "Next appointment & to-dos"). "Questions to follow up" still doesn't (questions, not tasks). The lecture template has no task section, so lecture homework isn't listed under ✅ Actions; left as is.
- **Samples reuse the synthetic eval cases** (build_data.py refuses any case not marked `synthetic`, so real recordings can never ship as samples).

- **A note the AI tagged [noted] is reserved for that line.** Without this, an earlier AI line repeating the words (the sample's risk line "…Marcus fixing it by Friday") took the user's "marcus android fix" and showed dark. The launch sample now shows exactly the 4 lines the user typed as theirs (a test expected 5; it was counting the bug).
- **Short version has no AI step**: it's built from the notes' Decisions / Action items / Open questions sections, so it's instant and free, and only as good as those sections.

- **Stopped here.** All 15 competitor wants plus the follow-ups are done; the only item left (command palette) isn't worth the added surface. The remaining ideas (lecture homework as tasks, IndexedDB storage, tags) change AI output or risk data, so they're listed for the owner instead.

## Needs the owner
See MORNING_REPORT.md §4 (real-key tests for vocabulary and prompts, real-mic test, consent wording, iPhone on-device check).
