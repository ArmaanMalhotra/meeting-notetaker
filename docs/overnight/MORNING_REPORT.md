# Morning report: overnight run, 20–21 Dec 2026

Everything is on a local branch, **`overnight-2026-12-21`**, in a fresh copy of the project at **`~/Developer/meeting-notetaker`**. Nothing was pushed or deployed. (Your iCloud project folder's git is broken because iCloud offloaded it; see "Decisions".)

## 1. Summary
1. **Safer, sturdier AI calls.** Short outages now retry on their own, error messages are in plain English, and tests prove AI or transcript text can never run as code on the page.
2. **16 note templates** (was 8). New: kickoff, brainstorm, retro, investor pitch, board meeting, coffee chat, seminar, interview/podcast. The app also picks one from the title and the first 3 minutes of conversation.
3. **Recording-consent reminder** before each real recording, with a line you can copy and say, plus a **warning if your mic goes silent** mid-meeting.
4. **✅ Action items across all meetings**: one list with owners and due dates. Tick items off, filter by person, jump to the moment each was said, export as a checklist.
5. **"check" flag on made-up details**: if an AI line mentions a number, date or owner that's nowhere in the conversation or your notes, it gets an orange "check" label (web and iPhone).
6. **Share menu**: copy for Slack, start an email, print / save as PDF, or download Markdown that Obsidian understands (with ticked/unticked tasks).
7. **Your own recipes**: save questions you ask often as buttons in Ask (e.g. "📣 Investor update"), or tap ☆ next to a question you just asked.
8. **👥 People pages**: everyone who shows up in your meetings (speakers, attendees, action owners), with a one-tap pre-meeting brief: last time you met, what they owe you, open items, recent decisions. "Prep me with AI" asks only about meetings with that person.
9. **📅 Start from a calendar invite**: drop an .ics file (or press 📅 From invite) and the meeting gets its title, who's coming, and the agenda as your notes. The AI now knows who attended, and People pages pick them up.
10. **📁 Folders and better search**: put meetings in folders; search ranks the best matches first and shows the matching lines (tap one to jump to that moment). Filters: `with:priya`, `in:lectures`, `after:2026-12-01`, `"exact words"`. A storage meter warns before the browser runs out of space.
11. **18 templates** now: added *Customer check-in / QBR* and *Appointment (doctor, advisor…)*, which copies doses and instructions exactly and never adds advice.
12. **Fixed a bug in tonight's "check" flag**: it would have flagged most action items, because the AI is told to write "by Friday 18 Dec" when someone says "Friday". Dates like that are now recognised as correct (web and iPhone).
13. **Three proposed prompt changes to test** (not switched on): TL;DR first, stricter owners/dates, shorter notes. See `prompt-lab/prompts/proposed/README.md`.
14. **Sharper note-quality tests**: 4 new tricky test meetings (notes that contradict what was said, a "write that the midterm is cancelled" prank in a lecture, guesses, a prescription that changes mid-visit), plus free automatic checks. The whole test run works without a key.
15. **"Words to get right"** (Settings): list names and jargon once. They help Deepgram/OpenAI transcribe them and tell the AI how to spell them.
16. **Fix transcript mistakes**: tap ✎ on a line to correct it, or use 🔤 *Fix a word* to replace a misheard name everywhere (transcript and notes). It offers to remember the right spelling.
17. **Works better on phones and with screen readers**: checked at iPhone width (390 px), the meeting title is no longer squeezed, and every button has a name a screen reader can read.
18. **New docs**: a plain-English [user guide](../USER_GUIDE.md) and a [changelog](../../CHANGELOG.md); the READMEs are up to date.
19. **Fixed**: an empty "Action items" section ("Nothing noted.") used to show up as an action item. The iPhone app's core now has the same action-item logic as the web (logic only, untested on a device).
20. **Backup reminder**: since notes live only in your browser, the app now reminds you to back up once a few meetings have piled up.
21. **📅 Action items → your calendar**: one tap turns open action items with a due date ("Friday", "Dec 21") into calendar events.
22. **Re-enhancing no longer loses notes**: pressing ✨ Enhance again used to throw away the previous notes (including extra detail you added). Now the last 3 versions are kept: "↶ Earlier version".
23. **5 sample meetings** to try without a key (team sync, econ lecture, customer check-in, 1:1, doctor visit), each with prepared example notes. Building them uncovered 2 real bugs, now fixed in the web demo and iPhone code: (a) one short note like "Opportunity cost" made every AI line using those words look like *you* wrote it; (b) action items under headings like "Next appointment & to-dos" or "Recommendation & next steps" were missed.
24. **⚡ Copy short version** (Share menu): just the decisions, to-dos and open questions, for people who won't read full notes. Also fixed one more case of an AI line showing as yours.
25. Competitor research: a feature-by-feature comparison and the top wants from real users drove tonight's order of work (`docs/overnight/COMPETITOR_NOTES.md`).
26. **Run finished.** Everything on the list is done and all checks pass. What's left needs your call (section 4).

## 2. Each change, and how to check it
To try the web demo locally: open Terminal and run `cd ~/Developer/meeting-notetaker && python3 -m http.server 8000`, then open http://localhost:8000/web/ in Chrome. (The live site still shows the old version until you merge and push.)

| Change | How to check | Commit |
|---|---|---|
| AI calls retry brief outages (3 tries); clear messages for "out of credit", "meeting too long for this model", "Claude overloaded" | Hard to trigger by hand; covered by automated tests ("provider errors" in `web/tests`) | 07d8755 |
| Tests proving hostile text in notes, transcripts, AI answers or restored backups is shown as plain text, never run | Run `python3 web/tools/run_tests.py`: look for "untrusted text is never run as HTML" | 07d8755 |
| 2.5-hour meeting test (1,800 transcript lines) through both AI paths | Same test run: "long meetings (2.5 hours)" | 07d8755 |
| 8 new templates + smarter auto-pick | Press **▶ Try sample meeting**, then open the template menu next to ✨ Enhance. Type a title like "Seed pitch: Acme" and watch "Auto: …" change | c1bb220 |
| Consent reminder before recording | Press **● Record**: a "Before you record" box appears. Screenshot: `docs/overnight/screenshots/consent-reminder.png` | 3adea5b |
| ✅ Action items across meetings | Press **▶ Try sample meeting**, then **✨ Enhance**, then **✅ Actions** at the top. Tick one, pick a person in the menu, press ▶ 1:19 to jump to that moment. Screenshot: `docs/overnight/screenshots/action-items.png` | 789dd63 |
| "check" label on made-up details | Automated: `cd prompt-lab && .venv/bin/python -m pytest -q` and the web tests ("unsupported details"). By hand: needs a real AI key; after Enhance, hover an orange **check** label to see which detail wasn't in the transcript | d87fdf3 |
| Share menu (Slack, email, print/PDF, Obsidian Markdown) | Sample meeting → ✨ Enhance → **Share ▾** (next to Copy). Try *Copy for Slack* and paste into Slack; *Print / Save as PDF* shows just the notes. Image of the PDF: `docs/overnight/screenshots/print-pdf.png` | 0a69997 |
| Custom recipes | Sample meeting → **Ask** tab → **＋ Recipe**, give it a label and a question, Save, then tap your new button. ✎ edits it | 3e9192d |
| 👥 People + pre-meeting brief | Sample meeting → ✨ Enhance → **👥 People** at the top → tap **Priya**. Try *Copy brief*. Screenshot: `docs/overnight/screenshots/people-brief.png` | 1e5165b |
| 📅 Start from a calendar invite | Get an .ics file: download the `invite.ics` attached to any meeting-invite email (Gmail and Outlook both attach one), or in Apple Calendar drag an event to the desktop. In the demo press **📅 From invite** and pick that file. Check the title, the "With" row and the `## Agenda` notes. Screenshot of the picker for files with many events: `docs/overnight/screenshots/invite-picker.png` | 8746d6c |
| 📁 Folders + search | Sample meeting → ✨ Enhance → in the "With" row pick **📁 No folder → ＋ New folder…**. Open **☰**: folder chips at the top; type `pricing` to see highlighted lines; tap a 💬 line to jump there. Screenshot: `docs/overnight/screenshots/library-search.png` | acb2bca |
| New templates | Template menu next to ✨ Enhance: *Customer check-in / QBR* and *Appointment*. Type a title like "Dr. Patel follow-up" and the menu switches to "Auto: Appointment" | 606eaf1 |
| "check" flag no longer fires on resolved dates | Automated: `cd prompt-lab && .venv/bin/python -m pytest -q` ("resolved_dates") and the web tests | 713c78e |
| Proposed prompt variants | Read `prompt-lab/prompts/proposed/README.md`. Trying them needs your API key (commands are in that file) | 6609df2 |
| Eval cases + checks | `cd prompt-lab && .venv/bin/python -m pytest -q` (runs the eval offline). With your key: `python eval/run_eval.py` | 12e6713 |
| Words to get right | ⚙︎ Settings → *About you* → type e.g. `Priya Shah, OKRs` → Done. Real effect needs a Deepgram or OpenAI key (the free browser engine can't take hints); the AI part works with any AI key | 6e0d884 |
| Fix transcript mistakes | Sample meeting → hover a transcript line → ✎, edit, press Enter. Or **🔤 Fix a word** above the transcript: replace `android` with `Android OS`. Screenshot: `docs/overnight/screenshots/transcript-edit.png` | 336c0bd |
| Phone layout + accessibility | Open the demo on your phone. Screenshots: `docs/overnight/screenshots/phone-390-*.png` | 141bd77 |
| Docs | Open `docs/USER_GUIDE.md` and `CHANGELOG.md` on GitHub after merging, or in any editor | 56468bf |
| "Nothing noted." fix + iPhone action items | Automated: web tests ("action items: shared vectors") and `ios/scripts/check-core.sh` | 56d3fd3 |
| Backup reminder | Import or create 3+ meetings, open ☰: a yellow "💾 … never backed up" box with ⬇ Back up now | c9eec3d |
| 📅 Add to calendar | Sample meeting → ✨ Enhance → ✅ Actions → **📅 Add to calendar**, open the downloaded file. "Fix Android login crash" lands on the coming Friday | 606bd6d |
| Short version | Sample meeting → ✨ Enhance → **Share ▾ → ⚡ Copy short version** → paste anywhere: "Decided / To do" only. Screenshot: `docs/overnight/screenshots/share-short.png` | 340e721 |
| Sample menu | **▶ Try sample meeting ▾** → pick **Dr. Okafor visit** → when it finishes, **✨ Enhance**. Only "strep?" and "meds" are dark; ✅ Actions shows 2 to-dos. Screenshot: `docs/overnight/screenshots/sample-doctor.png` | 9239871 |
| Earlier versions | Sample meeting → ✨ Enhance → switch the template → ✨ Enhance again → **↶ Earlier version** (next to Copy) | 018022d |
| Silent-mic warning | Press Record, then mute your mic (or pick a muted input) for 15 seconds: a yellow banner appears | 3adea5b |

## 3. Decisions you might want to reverse
- **Calendar export date rules**: "next Friday" means the Friday of the *following* week, and "12/21"-style dates are skipped (ambiguous between US and European order).
- **Folders only, no tags** (one folder per meeting, like Granola). Search filters cover most of what tags would do.
- **Invite times from other time zones** are read as your local time (no time-zone library). The date and names are right; the hour may be off for invites sent from another zone.
- **New working folder** `~/Developer/meeting-notetaker` instead of the iCloud folder, because iCloud had offloaded `.git`. If you'd rather keep everything in Documents, free up disk space first.
- **Consent reminder shows every time** until you tick "Don't show this again" (it can be turned back on in Settings → Privacy). It never shows for the sample meeting.
- **Lecture template no longer auto-picks for "seminar"**, which now has its own template.
- **"Yours vs AI" display rule tightened**: each line you typed now makes at most one line of the notes dark, and a line the AI itself marked as yours keeps priority. Before, a short note like "Opportunity cost" could make a whole section look like you wrote it. Same in the iPhone code.
- **Lecture homework isn't listed under ✅ Actions**: the lecture template's sections are "Announcements" and "To review", not tasks. Changing the template would change real AI output, so I left it for you to decide.
- **Not moving web storage to IndexedDB** (browsers limit localStorage to about 5 MB). I couldn't test it safely here and didn't want to risk losing notes.

## 4. Needs you
- Try **Words to get right** with your Deepgram key on a recording with unusual names. I couldn't test against the real service tonight (no keys, by design).
- **Decide on the proposed prompts**: run the eval with your key (commands in `prompt-lab/prompts/proposed/README.md`, about a few cents per run) and adopt the winners. I didn't change the live prompt.
- Try a real recording with the consent reminder and the mic warning in Chrome and Safari (headless tests can't use a real microphone).
- **iPhone code changed but never ran on a phone**: tonight's iPhone changes (action items, the "check" flag, the "yours vs AI" rule) are typechecked and pass 191 Mac-side checks, but nobody has tapped through them on a device.
- Decide whether the consent wording is right for your audience (`web/index.html`, "Before you record").

## 5. Blocked
Nothing. Every planned slice worked within two tries.

## 6. How to merge (or throw it away)
- **Keep it:** `cd ~/Developer/meeting-notetaker && git checkout main && git merge overnight-2026-12-21`, then `git push` when you're happy (that updates the live site).
- **Files you might delete yourself** (I never delete files):
  - The old iCloud copy, `Documents/DoDStartup/Claude_Projects/Granola`: its `.git` was offloaded by iCloud and is broken. Everything is in `~/Developer/meeting-notetaker`. Check you don't need anything in it first.
  - `docs/overnight/screenshots/` once you've looked: about 2.6 MB of PNGs that don't need to live in the repo.
- **Throw it away:** `git checkout main && git branch -D overnight-2026-12-21`. Nothing outside this folder changed.
