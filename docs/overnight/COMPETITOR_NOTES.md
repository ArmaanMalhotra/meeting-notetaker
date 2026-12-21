# Competitor notes (researched 2026-12-20)

Web research covered official product pages and changelogs, Hacker News threads, Granola's App Store reviews, and third-party reviews. **Reddit couldn't be fetched directly** (the search tool blocks it), so Reddit evidence is second-hand. Pricing mostly comes from third-party blogs and changes often. Sources are listed at the end.

## 1. Feature matrix: them vs us (built by reading our code, 2026-12-20)

"Web" = the browser demo (`web/js/*`). **Web column updated at the end of the overnight run** to show what was built tonight. "iOS" = `ios/` (typechecked, never run on a device).
✅ = has it · ◐ = partial · ✗ = missing · 💰 = paid plan only.

| Feature | Granola | Otter | Fireflies | Fathom | Jamie | Notion | Apple Notes | Plaud | **Us: web** | **Us: iOS** |
|---|---|---|---|---|---|---|---|---|---|---|
| No bot joins the call | ✅ | ✗ (bot) | ◐ | ✗ (bot) | ✅ | ◐ | ✅ | ✅ (device) | ✅ | ✅ |
| In-person / phone mic recording | ✅ | ✅ | ✅ | ✗ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Live transcript while recording | ✅ | ✅ | ✅ (Dec 2026) | ✅ | ✗ | ✅ | ✅ | ◐ | ✅ (browser / Deepgram / OpenAI) | ✅ (Apple speech) |
| **Audio kept for playback** | ✗ | ✅ | ✅ | ✅ | ✗ | ✗ | ✅ | ✅ | ✅ (tap any citation) | ✅ |
| Your typed notes merged with AI ("enhance") | ✅ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✅ (your lines dark, AI grey, every user line kept) | ✅ |
| Citations from note → transcript moment | ✅ (chat) | ◐ | ◐ | ◐ | ✗ | ✗ | ✗ | ✗ | ✅ (every AI line) | ✅ |
| Fill a heading / expand a line from transcript | ◐ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✅ (⌘J, ＋ More detail) | ✗ |
| "Catch me up" mid-meeting | ✅ (live ask) | ✅ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✅ | ✗ |
| Templates by meeting type | ✅ (not on mobile) | ✅ | ✅ | ✅ (5/mo free) | ◐ | ◐ | ✗ | ✅ | ✅ 18 + auto-pick | ✅ 18 + auto-pick |
| Speaker labels + rename everywhere | ◐ (A/B) | ◐ | ✅ | ✅ | ✅ | ◐ | ✗ | ✗ (removed Oct 2026) | ✅ (Deepgram; click to rename) | ◐ (store supports rename; Deepgram) |
| Chat with one meeting | ✅ | ✅ | ✅ (credits) | ✅ | ✅ | ✅ | ✗ | ✅ | ✅ | ✅ |
| Chat across all meetings | ✅ (30 days free) | ✅ | ✅ (20 credits) | ✅ | ✅ | ✅ | ✗ | ✅ | ✅ (stuffs ≤300k chars) | ✅ (keyword retrieval + citations) |
| Saved prompts ("recipes") | ✅ (custom + shared) | ◐ | ✅ (AI apps) | ✗ | ✗ | ✗ | ✗ | ◐ | ✅ custom recipes (tonight) | ✗ |
| Action items tracked across meetings | ◐ | ✅ dashboard | ✅ Tasks tab | ◐ | ◐ | ✅ (tasks) | ✗ | ◐ | ✅ drawer: owners, due dates, tick off, calendar file (tonight) | ✗ |
| People / company pages | ✅ | ✗ | ◐ | ✗ | ✗ | ◐ | ✗ | ✗ | ✅ people pages (tonight) | ✗ |
| Pre-meeting brief | 💰 (calendar, external only) | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✅ free, from past notes (tonight) | ✗ |
| Calendar context (title, attendees) | ✅ (OAuth) | ✅ | ✅ | ✅ | ✅ | ✅ | ✗ | ✗ | ◐ import an .ics invite, no OAuth (tonight) | ✗ |
| Folders / tags | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ◐ folders (tonight), no tags | ✅ folders + trash |
| Full-text search | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ ranked + snippets + filters (tonight) | ✅ SQLite FTS5 |
| Follow-up email / Slack copy | 💰 / ✅ | ✅ | ✅ | ✅ | ✅ | ◐ | ✗ | ◐ | ✅ Slack / email / short version / PDF (tonight) | ◐ share sheet |
| Plain Markdown export | ◐ (24h link) | ◐ | ◐ | ◐ | ◐ | ✗ transcripts | ◐ | ◐ | ✅ front matter + tasks (tonight) | ✅ (YAML front matter) |
| Full backup / restore | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✅ JSON | ✗ |
| Upload an existing recording | ✅ | ✅ (3 free) | ✅ | ✗ | ✅ | ✗ | ✗ | ✅ | ✅ (Deepgram / OpenAI key) | ✗ |
| Recording-consent reminder | ◐ | ✗ (sued) | ✗ (sued) | bot notice | ✗ | ✅ | ✅ (calls) | ✗ | ✅ before each recording (tonight) | ✅ onboarding |
| Silent-mic / lost-recording protection | ✗ (top complaint) | ◐ | ◐ | n/a | ? | ? | ✅ | ◐ | ◐ silent-mic + no-words warning (tonight) | ✅ crash journal (untested on device) |
| Choose your own AI model | 💰 | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✅ 11 providers + any OpenAI-compatible URL / Ollama | ◐ Claude or Apple |
| Free with no caps | ✗ (30-day history) | ✗ (30 min) | ✗ (credits) | ◐ | ✗ | ✗ | ✅ | ✗ (minutes) | ✅ (you pay your AI provider) | ✅ |
| Works fully offline / on-device | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✅ | ✗ | ◐ (Ollama + Safari speech) | ✅ (Apple speech + Apple Intelligence) |
| Open source | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✅ | ✅ |

## 2. Top 15 things notetakers want that we lack or do badly
Ranked by how often each comes up × how much it matters to a person taking notes. Evidence is in the scratch research (sources below).

1. **Recordings that silently fail or get lost** (complaint #1 across sources). The web demo has a level meter but no warning when the mic goes silent. → *Silent-mic warning; consent + "still recording?" reminders.*
2. **Action items with owner and due date, tracked across meetings.** Otter and Fireflies have dashboards. ADHD writers say "capture is solved, follow-through isn't." We only have an Ask recipe. → *Action-items page: checkable, filterable, exportable, linked to the moment it was said.*
3. **Wrong owners and invented deadlines.** One test found 3 of 11 action items had the wrong owner and 2 had invented dates. → *Stricter post-processing (flag a date that isn't in the transcript, "Owner unclear" over guessing) + proposed prompt variant.*
4. **Recording-consent reminder.** Granola, Otter and Fireflies are all being sued. The web demo has none. → *A one-time consent reminder + a copyable "I'm taking AI notes" line.*
5. **Speaker naming.** We have rename-everywhere, but names aren't used anywhere else (no per-person view). → *People pages.*
6. **Per-person history and pre-meeting briefs.** Granola's briefs are paid, calendar-only and external-only. → *People page ("everything with Sam") + "Prep me" brief from past notes.*
7. **Paste-ready follow-ups.** People want an email, Slack or Notion version, not raw Markdown. → *Copy as Slack / email (mailto) / Notion + a clean print/PDF stylesheet.*
8. **Summaries too long or generic; people want the TL;DR first.** → *Proposed prompt variant with a 3–5 bullet TL;DR (owner to eval); "TL;DR" export option.*
9. **Saved custom prompts (recipes).** Granola's "/" recipes are a headline feature. Ours are fixed. → *Custom recipes saved locally.*
10. **Calendar context.** Every paid tool uses calendar OAuth. We have none. → *Import an .ics file (no OAuth, no account) to pre-fill title, attendees and agenda.*
11. **Organisation and search.** The web has no folders or tags, and search is unranked substring matching. → *Folders and tags, filters, ranked results with snippets.*
12. **Markdown for Obsidian** with front matter and `- [ ]` tasks. iOS has front matter; web doesn't. → *Web export parity with iOS: YAML front matter and checkbox tasks.*
13. **Names and jargon transcribed wrong.** Granola's dictionary is Business-only. → *Personal vocabulary list: sent as Deepgram keyterms / OpenAI prompt, and given to the AI as spelling hints.*
14. **Editing the transcript** to fix a misheard word, then re-enhancing. → *Inline transcript edit.*
15. **Long meetings and lectures.** Rivals cap at 30–90 minutes. We have no caps, and tonight added a 2.5-hour test plus a clear "too long for this model" message. Storage is the next limit: localStorage is ~5 MB. → *Storage meter + warning.*

Sales framework templates (BANT/MEDDPICC/SPICED) are common in sales tools, as is a customer success template. These are cheap to add.

## 3. Five things we can do that they can't or won't
1. **Keep the audio, linked to every line.** Granola, Jamie and Notion delete audio. We keep it on the device, and every AI line has a chip that plays the exact moment. Users can verify a name or number in one tap, the most direct answer to "AI got it wrong".
2. **Process on the device.** The iOS app runs Apple speech + Apple Intelligence with nothing leaving the phone. The web demo can use Safari's speech + Ollama on your own computer. None of the funded rivals offer a no-cloud path.
3. **Plain Markdown you own.** Copy, download, a full JSON backup, and (iOS) Markdown with front matter for Obsidian. No 24-hour export links, no hidden 30-day history, no lock-in if we disappear (cf. Limitless).
4. **Bring your own model.** 11 providers, any OpenAI-compatible URL, or a local model. No credit meters, no paywalled model choice, no per-meeting caps. You pay your provider directly, often cents per meeting, and Gemini's free tier makes it $0.
5. **No bot joins the call, and no server at all.** There's no company server to leak, subpoena, or train on your meetings. That's simpler for consent (only the people in the room) and immune to "share links public by default" mistakes.

## Sources (main ones)
- Granola: https://www.granola.ai/updates · https://www.granola.ai/pricing · https://docs.granola.ai/help-center/taking-notes/transcription · https://docs.granola.ai/help-center/taking-notes/pre-meeting-briefs · https://apps.apple.com/us/app/granola-ai-meeting-notes/id6739429409?see-all=reviews&platform=iphone · class action: https://btlaw.com/en/insights/alerts/2026/what-the-granola-class-action-means-for-companies-building-and-deploying-conversation-capture-tools
- Otter: https://otter.ai/blog/action-item-management · https://help.otter.ai/hc/en-us/articles/4403627500951-Troubleshoot-audio-recording-problems
- Fireflies: https://guide.fireflies.ai/articles/8937818258-learn-about-fireflies-mobile-app · https://guide.fireflies.ai/articles/1901313269-how-to-integrate-asana-with-fireflies
- Fathom templates: https://help.fathom.video/en/articles/640768 · Superhuman acquisition: https://techcrunch.com/2026/09/14/superhuman-acquires-yc-backed-notetaker-fathom-as-productivity-platforms-push-for-agentic-work/
- Notion: https://www.notion.com/product/ai-meeting-notes · https://tldv.io/blog/notion-ai-meeting-notes-review/
- Apple: https://support.apple.com/guide/iphone/record-and-transcribe-audio-iphbe11247b5/ios
- Plaud: https://www.plaud.ai/pages/plaud-ai-plan-pricing · https://tldv.io/blog/plaud-notepin-review/
- User complaints: https://metawhisp.com/blog/granola-reddit-reviews/ (competitor tally of Reddit) · https://anarlog.so/blog/granola-ai-complaints/ (competitor) · https://news.ycombinator.com/item?id=44725306 · https://news.ycombinator.com/item?id=50454625 · https://www.getmeetly.ai/blog/ai-meeting-notes-accuracy/ · https://vibe.us/blog/ai-note-taking-for-adhd/
