# AI Meeting Notetaker Competitor and User-Complaint Research (as of 2026-12-20)

## Method and caveats (read first)
- Sources are web search plus page reads done on 2026-12-20. Official pages were used where possible: granola.ai/updates, granola.ai/pricing, the Granola Recipes blog, notion.com, Fathom help docs, Fireflies KB, Otter help, and HN threads.
- **Reddit itself could not be fetched.** The search tool blocks reddit.com, so all Reddit evidence here comes through secondary write-ups. Many of those write-ups are by competitors: MetaWhisp (a tally of 116 Reddit verdicts) and Anarlog (a co-founder's complaint list). Treat their counts as indicative only.
- Many pricing numbers come from third-party pricing blogs dated Oct–Dec 2026, and those blogs disagree. Pricing changes often. Anything not confirmed on an official page is marked **(unverified)**.
- The App Store review page for Granola was readable. Other App Store review text was not directly read.

---

## 1. Per-product summaries

### Granola (the main benchmark)
Source: https://www.granola.ai/updates , https://www.granola.ai/pricing , https://www.granola.ai/blog/say-hello-to-recipes

**Core model:** No bot joins the call. It captures device audio while you type rough notes, then AI "enhances" your notes with the transcript. It **does not keep audio**. Granola's own transcription docs say "no audio files to play back later" (https://docs.granola.ai/help-center/taking-notes/transcription).

**Key features (with dates from the official updates page):**
- **Templates.** Custom note templates are on all plans. The docs say templates cover "sales calls, 1:1s, stand-ups, and more" (https://docs.granola.ai/help-center/taking-notes/customise-notes-with-templates). A third-party reviewer saw these in the picker: 1 to 1, Customer Discovery, Stand Up, Pitch, User Interview. A claim of "29 built-in templates" is **(unverified)**. App Store complaint (Sep 2026): **you can't apply a template from the iPhone/iPad app**.
- **Chat across meetings.** "Ask Granola" across all meetings launched 8 May 2025. Chat about a person or company using several meetings as context came 11 Mar 2025. Chat was rebuilt as "agentic" on 21 Apr 2026, adding **inline citations linking back to the source meeting** and search across Team Space and shared notes. Chat's scope depends on where you open it: one meeting, home (all meetings), a folder, or a person/company page. You can also ask during a meeting ("Ask Granola live", Jan 2025).
- **Recipes** (30 Sep 2025). Saved reusable prompts, invoked by typing "/" in Chat. Some were written by outside experts (Lenny Rachitsky, Matt Mochary). Examples: "Coach me", "Prep me", "Write a brief", "Improve our sales process", "Pro PRD". You can create your own and share them or keep them private.
- **Folders, shared spaces and sharing.** Team Folders (14 Jul 2025), "Shared with me" (17 Sep 2025), @mentions plus trash/restore (Dec 2025). Share links: **The Verge reported on 2 Apr 2026 that notes were "viewable to anyone with the link" by default**. Settings now offer public / company-only / disabled (https://docs.granola.ai/help-center/consent-security-privacy/sharing-controls).
- **People and Companies views** (8 Sep 2025), launched alongside the Attio and Zapier integrations. Attendee cards appear on mentions (Jan 2026).
- **Pre-meeting Briefs** (20 May 2026). Shows who you're meeting, what you discussed last time, and what matters now. Briefs are built overnight, only for **external** meetings, and need Google Calendar plus a Business plan (https://docs.granola.ai/help-center/taking-notes/pre-meeting-briefs).
- **Agent brief** (11 Nov 2026). A daily snapshot of your work, written for Claude or ChatGPT to use as background.
- **MCP server** (4 Feb 2026). Connects notes to Claude, ChatGPT and Cursor. On Basic it covers only the last 30 days.
- **Editing.** Ask Granola to change tone or length (Jul 2025). Delete specific parts of a transcript (28 Jan 2026). Regeneration warnings (Jan 2026).
- **Other.** Follow-up emails (Business only). Workspace dictionary for custom vocabulary (Business only). Notes in 32 languages (Sep 2026). Better copy/paste to Slack (Jan 2026). One-click Notion share (Feb 2025). File uploads as context (Jun 2025).
- **Mobile.** iOS app for in-person meetings (30 Apr 2025), notes for phone calls (Sep 2025), Android (1 Jul 2026), Apple Watch (28 Jul 2026). An App Store reviewer reported Watch recordings failing to sync. Mobile transcripts label speakers A/B. Mobile uses one transcription language per meeting.

**Pricing (official page):**
- **Basic: $0.** 30-day history (older notes are stored but hidden). Templates, Recipes, shared folders and Slack included. Chat across meetings is "Auto" model only.
- **Business: $14/user/mo.** Unlimited history, model selection, briefs, follow-up emails, dictionary, Notion/HubSpot/Zapier/Attio, and API.
- **Enterprise: from $35/user/mo.** Adds SSO/SCIM, HIPAA, and org-wide retention and deletion. The old ~$18 Individual plan was reportedly retired Feb 2026 **(unverified)**.

**2026 controversies:**
- *Chamberlain v. Granola* (N.D. Cal., filed 30 Jul 2026) is a proposed class action alleging silent capture and training by default (https://btlaw.com/en/insights/alerts/2026/what-the-granola-class-action-means-for-companies-building-and-deploying-conversation-capture-tools).
- Training on user data is on by default for non-Enterprise plans, with an opt-out (https://docs.granola.ai/help-center/consent-security-privacy/security-privacy-data-faqs).
- Export emails a download link that expires after 24h and includes only notes that have a summary (https://docs.granola.ai/help-center/sharing/exporting-notes).

### Otter.ai
Source: https://otter.ai/pricing , https://otter.ai/blog/otter-ai-evolves-from-ai-notetaker-to-create-100b-enterprise-conversational-knowledge-engine-market

- **Model.** OtterPilot bot auto-joins Zoom, Meet and Teams from your calendar. Also records in person on mobile, with a live transcript.
- **Otter Meeting Agent.** Voice-activated "Hey Otter" during calls to ask questions or add action items, starting on Zoom. A Mar 2025 launch date is likeliest; sources conflict.
- **Action Items dashboard.** Consolidates commitments from all meetings into one list.
- **AI Chat across meetings.** "Work mode" (rolling out) can create Jira tickets or draft Gmail emails after asking permission.
- **2026 changes.** 28 Apr 2026 "Conversational Knowledge Engine" launch: expanded MCP server (OAuth, works with Claude, ChatGPT, Cursor and Perplexity; on all plans per pricing coverage), AI Chat, and Otter for Desktop.
- **Templates.** Custom Meeting Type Templates on all plans, workspace or personal, buildable with natural-language prompts (https://help.otter.ai/hc/en-us/articles/31402572907415-Custom-Meeting-Type-Templates). A one-on-one template is confirmed. The full built-in list is **(unverified)**.
- **Integrations.** Salesforce/HubSpot sync through the Sales Notetaker (Enterprise only, per one source).
- **Pricing (third-party, Nov 2026):**
  - Basic free: 300 min/mo, **30 min per conversation**, 3 lifetime imports.
  - Pro: $16.99/mo, or $8.33/mo billed annually. 1,200 min/mo and 90 min per conversation.
  - Business: $30/mo, or $19.99/mo billed annually. Unlimited meetings and 4h per conversation.
  - Enterprise: custom. SSO and API.
  - Source: https://tldv.io/blog/otter-pricing/
- **Problems.**
  - *In re Otter.AI Privacy Litigation*: core wiretap, CIPA and BIPA claims survived dismissal (Aug 2026, per secondary sources) (https://www.sheppard.com/insights/blogs/when-ai-takes-notes-court-allows-privacy-claims-against-otterai-to-proceed).
  - Speaker labels often fall back to "Speaker 1/2" (G2).
  - Phone calls and other mic-using apps interrupt recordings. Force-quitting the app mid-upload loses audio (https://help.otter.ai/hc/en-us/articles/4403627500951-Troubleshoot-audio-recording-problems).

### Fireflies.ai
Source: https://fireflies.ai/pricing , https://guide.fireflies.ai/articles/9547055509-Fireflies-AI-Meeting-Summaries:-View,-Customise,-Expand,-Regenerate

- **Model.** Bot auto-joins calls. Desktop and Chrome capture without a bot also exist. The mobile app records in person with One-Touch Record, has a **Tasks tab** of action items, and added live transcripts while recording in Dec 2026 (https://guide.fireflies.ai/articles/8937818258-learn-about-fireflies-mobile-app).
- **AskFred chat** works across meetings and is metered by AI credits.
- **Templates and "AI Apps".** General Summary (the default), 1:1, Team Meeting, Standup, Sales Discovery, Hiring, and a BANT-style sales summary. Custom templates can be built from instructions or sample notes.
- **Action items to Asana tasks.** You pick the workspace, project and section, and can **auto-assign by owner email** (https://guide.fireflies.ai/articles/1901313269-how-to-integrate-asana-with-fireflies). Many other CRM and PM integrations exist.
- **Pricing (third-party, Dec 2026):**
  - Free: $0.
  - Pro: $10/seat billed annually, or $18 monthly.
  - Business: $19/seat billed annually, or $29 monthly.
  - Enterprise: $39/seat, annual only.
  - **AI credits are a one-time pool per workspace:** 20 on Free/Pro, 30 on Business, 50 on Enterprise. Top-ups are about $0.10/credit, and questions spanning many meetings cost more.
  - Free plan has 400 min of storage. Recording caps: 2h on Pro, 3h on Business, 4h on Enterprise.
  - Free accounts created from 1 Sep 2026 get unlimited transcription only if auto-join is on (otherwise 3 meetings).
  - Source: https://www.sentra.app/articles/fireflies-ai-pricing , https://www.usecarly.com/blog/fireflies-ai-pricing/
- **Problems.** Fireflies faces a consent lawsuit too, mentioned in coverage of the Granola suit **(details unverified)**.

### Fathom
Source: https://www.fathom.ai/pricing , https://help.fathom.video/en/articles/640768

- **Model.** A visible bot joins Zoom, Meet and Teams by default. Bot-free capture is in beta **(unverified)**.
- **Features.** Unlimited recordings and transcripts on the free plan. AI summaries, action items, follow-up email drafts, Ask Fathom chat, clips, and Zapier. CRM sync is on Business only.
- **Summary templates.**
  - General: chronological, Q&A, general summary, action items only.
  - Sales: SPICED, MEDDPICC, BANT, Demo, Discovery.
  - Other: Project Kick-Off, Candidate Interview, Customer Success (REACH), One-on-One, Project Update, Retrospective.
- **Pricing (third-party):**
  - Free: unlimited recordings, but **advanced summaries capped at 5 calls/mo**, after which it falls back to the General template.
  - Premium: $16/mo annual, or $20 monthly.
  - Team: $15/user annual, or $19 monthly (2-user minimum).
  - Business: $25/user annual, or $34 monthly.
  - Source: https://www.claap.io/blog/fathom-pricing
- **2026 change.** **Superhuman (formerly Grammarly) acquired Fathom on 14 Sep 2026.** It plans to fold Fathom into its mail, calendar, docs and Go assistant. As of announcement, "nothing changes today" (https://techcrunch.com/2026/09/14/superhuman-acquires-yc-backed-notetaker-fathom-as-productivity-platforms-push-for-agentic-work/).

### tl;dv
Source: https://tldv.io/app/pricing/ , https://intercom.help/tldv/en/articles/9670088-meeting-templates

- **Model.** Bot-based recorder for Zoom, Meet and Teams.
- **Templates.** A meeting-template library (BANT given as the example). Custom multi-section templates can **auto-apply to matching meetings**. MEDDICC on Pro is **(unverified)**.
- **Multi-meeting AI reports** (query across call history), coaching playbooks and an MCP server are on Business.
- **Pricing (third-party, conflicting):**
  - Pro: about $18/seat billed annually, or $29 monthly.
  - Business: about $29/seat billed annually, or $39 monthly. Older articles say $59.
  - Free: lifetime AI-note caps; after the cap, only the first 10 min of each meeting gets AI notes **(unverified)**.
  - Source: https://scribbl.co/post/tldv-pricing

### Jamie
Source: https://www.meetjamie.ai (pricing via https://scribbl.co/post/jamie-ai-pricing , https://aivario.com/tools/jamie)

- **Model.** Bot-free and EU-hosted. Records on-device on Mac, Windows and iPhone, including in-person meetings.
- **Features.** Speaker recognition, 99+ languages, automatic detection of tasks and decisions, and "Ask Jamie" chat across meetings. CRM, API, webhooks and MCP are on Pro.
- **Limits.** **No live transcript**; notes arrive after the call. **Audio is deleted after transcription, so there is no playback.**
- **Pricing (third-party, Dec 2026 snapshot; unverified):**
  - Free: 10 notes/mo, 30-min cap.
  - Plus: $24/mo for 20 notes, 2h cap.
  - Pro: $46/mo, unlimited notes, 5h cap.
  - Team: about $37/seat.

### Bluedot
Source: https://www.bluedothq.com (pricing via https://saastracker.org/products/bluedot , https://www.meetjamie.ai/blog/bluedot-review)

- **Model.** Bot-free capture through a Chrome extension or desktop app. Apps for Mac, Windows, iOS, Android and Apple Watch.
- **Features.** 100+ languages, summaries, action items, custom templates (Pro), CRM/ATS integrations (Business), plus an MCP server and Claude/ChatGPT connectors.
- **Phone calls.** Records outgoing calls only, and only through its own in-app dialpad.
- **Privacy.** Data hosted on AWS in Frankfurt. SOC 2 Type II. Says it never trains on customer data.
- **Pricing (third-party, Oct–Nov 2026):**
  - Free: 5 meetings lifetime, 1h cap.
  - Basic: $14/mo annual, or $18 monthly. Audio only, 1h cap.
  - Pro: $20/mo annual, or $25 monthly. Video, unlimited length, templates.
  - Business: $32/mo annual, or $39 monthly.
  - **Recordings are deleted one month after a downgrade.**

### Notion AI Meeting Notes / "Notion Notetaker"
Source: https://www.notion.com/product/ai-meeting-notes

- **Features.**
  - Captures Zoom, Meet, Teams and Slack calls, plus mobile capture on iOS and Android ("coffee chats, hallway conversations").
  - Transcript, summary with action items, and calendar sync to file meetings.
  - Meetings live next to tasks and docs. Transcripts can be turned into PRDs or plans.
  - Workspace-wide consent disclosure, custom transcript retention, and "never used to train AI models".
  - Bulk import from other notetakers.
- **Audio.** Mobile audio is uploaded, then deleted after processing (secondary source).
- **Pricing.** Full use needs Business at about $20/seat/mo annual or $24 monthly, or Enterprise. Free and Plus get a trial only. Reported cap of 10h/day per user (https://scribbl.co/post/notion-ai-meeting-notes).
- **Problems.** An Oct 2026 retest found it labelled the other person "Others" on a 1:1 call, and that **you can't export transcripts out** (https://tldv.io/blog/notion-ai-meeting-notes-review/).
- **2026 change.** Renamed "Notion Notetaker" around 1 Dec 2026 per secondary coverage. The official page uses "Notion Notetaker" branding, but the date is **(unverified)**.

### Apple Notes / Voice Memos (iOS 18 to iOS 27)
Source: https://support.apple.com/guide/iphone/record-and-transcribe-audio-iphbe11247b5/ios , https://support.apple.com/guide/iphone/summarize-an-audio-recording-iph59143007d/ios

- **Notes.** Records audio with a **live transcript stored inside the note**. Pause and resume are supported. An Apple Intelligence summary of the transcript requires an iPhone 15 Pro or 16-series or later.
- **Voice Memos.** Transcripts on iPhone 12 and later (about 10 languages). Summaries come via Writing Tools.
- **Phone calls.** Call recording and transcription save to Notes. Both parties hear a notice. Not available in the EU.
- **Limitations (third-party):** **no speaker labels** (one block of text), a fixed summary format, no meeting templates, no cross-meeting search or chat, no action-item tracking. Transcription uses the system language.
- I found **no confirmed iOS 27 meeting-specific additions** **(unverified either way)**. Apple's built-in recorder is the free baseline that users compare against.

### Plaud (hardware recorder)
Source: https://www.plaud.ai/pages/plaud-ai-plan-pricing

- **Hardware.** Note Pro is about $179–189. NotePin S is about $179.
- **App.** Templates, "Ask Plaud" (query across all recordings), and audio kept for playback.
- **Plans.**
  - Starter: free, 300 min/mo.
  - Pro: about $99.99/yr, 1,200 min/mo.
  - Unlimited: about $239.99/yr.
  - Top-ups: 600 min for $12.99. Unused minutes don't roll over.
  - Separate "Plaud Credits" for work modes **(unverified)**.
- **Ratings.** 4.9 on the App Store (about 24k ratings) and 4.7 on Trustpilot.
- **Complaints.**
  - **In Oct 2026 it dropped automatic recognition of other speakers**, so users now rename speakers by hand in every recording (https://tldv.io/blog/plaud-notepin-review/).
  - A subscription on top of the hardware price.
  - Proprietary charging cable.
  - Cloud-only processing.
  - Phone-call capture doesn't work with earbuds.

### Limitless, Bee and Omi (wearables)
Source: https://www.omi.me/pages/learn-omi-vs-limitless , https://luci.memories.ai/blog/limitless-pendant-discontinued-alternatives

- **Limitless.** Meta acquired it and halted Pendant sales on 5 Dec 2025, with support promised for about a year. One source says the site was down by 14 Dec 2026 **(unverified)**. Lesson for users: **export your data**, because vendor lock-in is real.
- **Bee.** Acquired by Amazon in 2025. About $50, US only.
- **Omi.** Open-source hardware and software at about $129–179, and can import Limitless transcripts.
- These are ambient, always-on devices, so they are a different job from meeting notes.

### Open-source and local competitors (your direct niche)
- **Anarlog** (formerly Hyprnote, YC S25). MIT license, local SQLite, BYOK, Rust (https://github.com/fastrepl/anarlog).
- **Meetily.** Local Whisper or Parakeet transcription plus Ollama.
- **Yogurt** (Show HN, late 2026, https://news.ycombinator.com/item?id=50454625). The template for your project.
- **Wafflenote, CallBro, Muesli.** CallBro stores everything as local Markdown files.
- None of these appear to be a strong **iPhone in-person** app, which is your opening.

---

## 2. Ranked list: what notetakers want or complain about (prioritised for a small local-first BYOK app)

Ranked by how often each item shows up across sources, multiplied by how well it suits a small local-first app.

1. **Silent capture failures and lost recordings.** Users found after the call that nothing was captured, and one founder said notes came out for only about 60% of calls. 7 of 8 reliability complaints in the Reddit tally describe lost or unrecorded calls. Otter warns that phone calls and force-quits lose audio. Granola Watch recordings failed to sync, per an App Store review. *Build:* write audio to disk in chunks continuously, show a visible input meter, auto-recover after a crash, and warn loudly if the mic goes silent. Sources: https://metawhisp.com/blog/granola-reddit-reviews/ , https://help.otter.ai/hc/en-us/articles/4403627500951-Troubleshoot-audio-recording-problems
2. **Who said what (speaker naming).** This was the top request in the Hyprnote HN thread (about 8 commenters; one called its absence a "show stopper" for standups) and in the Yogurt thread (about 7). The Reddit tally logged 8 complaints (shared rooms show everyone as "Me"). Plaud removed automatic speaker ID in Oct 2026 and users are angry. *Build:* rename a speaker once and apply it everywhere, plus optional voice enrollment. Sources: https://news.ycombinator.com/item?id=44725306 , https://tldv.io/blog/plaud-notepin-review/
3. **Keep audio and allow click-to-replay for verification.** Granola, Jamie and Notion all discard audio. "No audio playback" is a recurring complaint (4 in the Reddit tally; tl;dv calls it the most common). Users can't check mangled names or numbers. *Your plan to keep audio plus cite timestamps is a real differentiator.* Sources: https://anarlog.so/blog/granola-ai-complaints/ , https://docs.granola.ai/help-center/taking-notes/transcription
4. **Hallucinations, wrong owners and invented deadlines.** One test produced 11 action items from a 40-minute call: 3 had the wrong owner and 2 had invented dates. Summarizers also turn "we could maybe" into "Decision:". *Build:* attach a timestamp citation to every bullet, use an "Unassigned / TO CONFIRM" placeholder instead of guessing, and flag bullets that have no citation. Sources: https://www.getmeetly.ai/blog/ai-meeting-notes-accuracy/ , https://gotranscript.com/en/blog/ai-meeting-summary-qa-checklist
5. **Privacy: local storage, no training, private by default.** Granola trains on data by default and its share links were public-by-default (The Verge, Apr 2026). About 10 HN commenters praised local-first or no-bot, and some said their company bans cloud notetakers. Sources: https://www.techbuzz.ai/articles/granola-s-private-ai-notes-are-public-by-default , https://news.ycombinator.com/item?id=44725306
6. **Consent without a bot.** Granola is sued for having no bot; Otter and Fireflies are sued over bots that join uninvited. A Yogurt HN commenter wants the recording warning repeated when new people join. *Build:* a one-tap "I'm recording" consent script or banner, a consent checkbox stored with each note, and an end-of-meeting reminder to stop. Sources: https://btlaw.com/en/insights/alerts/2026/what-the-granola-class-action-means-for-companies-building-and-deploying-conversation-capture-tools , https://news.ycombinator.com/item?id=50454625
7. **Action items with owner and due date, tracked across meetings.** Otter has a consolidated Action Items dashboard, Fireflies has a mobile Tasks tab and auto-assigns owners in Asana, and an Obsidian plugin (Take Note) outputs checkboxes with owner, priority and due date. ADHD writers say "capture is solved, follow-through isn't." *Build:* a global open-tasks list where each task links back to its meeting timestamp. Sources: https://otter.ai/blog/action-item-management , https://github.com/stevelohwc/obsidian-take-note , https://vibe.us/blog/ai-note-taking-for-adhd/
8. **Markdown and plain-file export (Obsidian, Logseq).** About 6 Hyprnote HN commenters wanted Markdown saved to a folder they choose. A Yogurt user pipes transcripts into Obsidian. Granola's export link expires after 24h. Notion can't export transcripts. *Build:* one-tap Markdown with YAML frontmatter (date, attendees, tags), action items as `- [ ]`, and the transcript in a separate file or a collapsible section. Sources: https://news.ycombinator.com/item?id=44725306 , https://docs.granola.ai/help-center/sharing/exporting-notes
9. **Templates by meeting type, available on mobile.** A Granola App Store reviewer complained that mobile can't apply templates, so notes "wait until a computer." Every major tool ships meeting-type templates (see section 3). Source: https://apps.apple.com/us/app/granola-ai-meeting-notes/id6739429409?see-all=reviews&platform=iphone
10. **Search and chat across all meetings, with citations.** It is a core feature everywhere, but it is metered: Fireflies uses a one-time 20-credit pool, tl;dv puts multi-meeting on Business, Granola's free tier is auto model with 30 days of history. An HN user who runs customer interviews through an LLM said it was a big win. *BYOK means no credit meter.* Sources: https://www.sentra.app/articles/fireflies-ai-pricing , https://news.ycombinator.com/item?id=43053921
11. **Paywalled history, caps and credits.** Granola Basic hides notes older than 30 days. Fathom caps advanced summaries at 5/mo. Otter caps free conversations at 30 min, and Jamie and Bluedot cap free meetings at 30–60 min. Plaud charges a subscription on top of the hardware. *BYOK plus local storage removes all of these, which is a strong pitch.* Source: https://www.granola.ai/pricing , https://tldv.io/blog/otter-pricing/
12. **Handling long meetings and lectures (90+ minutes).** Otter's free tier cuts off at 30 min and Pro at 90. College users need full 90-minute lectures, and a dyslexic student praised Granola for lectures. *Build:* chunked transcription plus a hierarchical summary for multi-hour recordings, and test with 2h audio. Sources: https://hellobord.com/blog/ai-note-taker-for-lectures , Granola App Store review above
13. **Summaries too generic, too short or fragmented, or nobody reads them.** The Reddit tally found 4 "too thin" complaints and reports of "long unbroken text blocks" (Jul 2026). One team's generic recaps got 0.3 clicks each, rising to 2.7 after tighter prompts (one anecdote). A survey claim that 68% of managers prefer a one-page summary is **(unverified)**. *Build:* a TL;DR of 3–5 bullets first, decisions and actions next, details collapsed below. Sources: https://metawhisp.com/blog/granola-reddit-reviews/ , https://cotera.co/articles/ai-meeting-summary-tool
14. **Names and jargon transcribed wrong (custom vocabulary).** Reviews say people and company names often come out wrong in Granola notes. Granola's "workspace dictionary" is Business-only. *Build:* a personal vocabulary list sent as an STT prompt or hint, plus auto-adding attendee names. Source: https://hirekai.ai/blog/granola-review , https://www.granola.ai/pricing
15. **Editing transcripts and fixing attribution by hand.** Granola only added "delete parts of transcript" in Jan 2026. Guides tell users to fix speaker labels after the call, and HyNote and HiNotes market "rename once, applies everywhere." *Build:* inline transcript editing that re-runs Enhance. Sources: https://www.granola.ai/updates , https://hynote.ai/best-ai-note-taker-with-speaker-identification
16. **Per-person history (people pages).** Granola's People and Companies views and "chat about a person" (Mar 2025) are a headline feature. Reviewers like retrieving past conversations by name. *Build locally:* tag attendees on each note, then show a person page listing their meetings, open action items and last-discussed topics. Source: https://www.granola.ai/updates
17. **Pre-meeting briefs.** Granola Briefs (May 2026) are Business-only, Google Calendar only, and external meetings only. A Kai review says "the prep loop does that loop well." *Build:* a "Prep me" button on a person page or calendar event that summarises past notes and open items with that person. Source: https://docs.granola.ai/help-center/taking-notes/pre-meeting-briefs
18. **Follow-up email or Slack message drafts.** Granola offers follow-up emails on Business only and improved Slack paste in Jan 2026. Fathom and Otter draft follow-ups. *Build:* a "Copy as email / Slack" button with formatting tuned to each. Source: https://www.granola.ai/pricing , https://www.granola.ai/updates
19. **Recipes, i.e. reusable custom prompts.** Granola's "/" recipes ("Prep me", "Coach me", "Write a brief", "Write PRD") are popular, and HN users value per-recording prompts (for example therapy notes or journaling). *Build:* user-editable prompt library and shareable prompt files. Source: https://www.granola.ai/blog/say-hello-to-recipes
20. **Choice of model (BYO model).** Yogurt HN users wanted a model selector and the option to offload to OpenRouter. Granola gates model selection behind Business. Source: https://news.ycombinator.com/item?id=50454625
21. **Languages and mixed-language meetings.** Granola's mobile app picks one language per meeting and can't re-transcribe. Apple supports about 10 languages. French and other languages were requested on HN. *Build:* language auto-detect plus re-transcribe from the kept audio, which keeping audio makes possible. Source: https://docs.granola.ai/help-center/customising-granola/multi-language
22. **MCP and agent access to notes.** Granola (Feb 2026), Otter (Apr 2026), Bluedot, Jamie and tl;dv all added MCP servers, and HN praised MCP as a key Granola feature. *For a local app, plain Markdown files are already agent-readable.* Source: https://otter.ai/blog/otter-mcp-your-meetings-now-power-every-tool-you-use
23. **Recording phone calls.** Granola can't capture the other side of iPhone calls, Bluedot only handles calls placed from its own dialpad, and Plaud needs the device stuck to the phone. iOS's own call recording saves to Notes. *Build:* import audio from Notes or Voice Memos, or any file, into your app's Enhance flow. Source: https://ajora.io/en/blog/can-granola-otter-fireflies-record-phone-calls/
24. **Importing and migrating from other tools; avoiding lock-in.** A Yogurt HN user wanted to migrate Granola notes (another tool added CSV import), Notion advertises bulk import, and the Limitless shutdown stranded users. *Build:* import of Granola export and audio files. Sources: https://news.ycombinator.com/item?id=50454625 , https://luci.memories.ai/blog/limitless-pendant-discontinued-alternatives
25. **Live transcript and in-meeting "ask".** Jamie is criticised for having no live transcript. Granola has "Ask Granola live", and Fireflies added live mobile transcripts in Dec 2026. HN users want words to appear in real time. Source: https://www.meetjamie.ai/blog/granola-review , https://news.ycombinator.com/item?id=44725306
26. **Sensible defaults for shared or team folders.** A Hyprnote HN commenter lost trust when Granola made a notes folder public to their whole org. *Lesson:* make anything shared opt-in. Source: https://news.ycombinator.com/item?id=44725306
27. **Student extras (flashcards, quizzes) and recording policy.** Lecture tools like Turbo AI, Notibo and Studr turn recordings into flashcards. Universities may require an instructor's permission to record. This is a niche add-on, so it ranks low. Source: https://hellobord.com/blog/ai-note-taker-for-lectures

**Things to avoid** (from HN or Reddit backlash): misleading claims on the landing page (logo walls, advertising speaker ID before it ships), analytics that contradict a "nothing leaves your device" promise, and paywalling SSO or admin features. Source: https://news.ycombinator.com/item?id=44725306

---

## 3. Most common meeting templates across tools

| Template | Granola | Fathom | Fireflies | Otter | tl;dv | Notes |
|---|---|---|---|---|---|---|
| **1:1 / One-on-One** | yes ("1 to 1") | yes | yes | yes | likely | Found in every tool checked |
| **Sales / Discovery call** | yes (Customer Discovery; sales calls) | yes (Discovery, Demo) | yes (Sales Discovery) | Sales Notetaker (Ent.) | yes | Often offered in framework variants: |
| — BANT | | yes | yes | | yes | most common sales framework |
| — MEDDPICC / MEDDICC | | yes | unverified | | unverified (Pro) | |
| — SPICED | | yes | | | | |
| **Stand-up** | yes | | yes (Daily Standup) | | | |
| **Team meeting / weekly sync / project update** | | yes (Project Update) | yes (Team Meeting) | | | |
| **Hiring / Candidate interview** | | yes (Candidate Interview) | yes (Hiring) | | | |
| **User / customer research interview** | yes (User Interview) | | | | | Common in Granola's founder/PM user base |
| **Investor pitch** | yes (Pitch) | | | | | |
| **Project kick-off** | | yes | | | | |
| **Retrospective** | | yes | | | | |
| **Customer success / account review** | | yes (REACH) | | | | |
| **General / default** | yes | yes (chronological, Q&A, action-items-only) | yes (General Summary) | yes | yes | |

Sources: https://docs.granola.ai/help-center/taking-notes/customise-notes-with-templates (Granola picker names from a third-party review, https://www.softwaretestinghelp.com/granola-ai-review/ , **partly unverified**), https://help.fathom.video/en/articles/640768 , https://guide.fireflies.ai/articles/9547055509-Fireflies-AI-Meeting-Summaries:-View,-Customise,-Expand,-Regenerate , https://help.otter.ai/hc/en-us/articles/31402572907415-Custom-Meeting-Type-Templates , https://intercom.help/tldv/en/articles/9670088-meeting-templates

**Most common, in order:**
1. 1:1
2. Sales or discovery call (BANT is the most common framework, then MEDDPICC and SPICED)
3. Stand-up
4. Team meeting or project update
5. Candidate interview
6. User or customer research interview
7. General/default, with format variants (chronological, Q&A, action-items-only)
8. Less common: Pitch, Project kick-off, Retro, Customer success

**Suggested starter set for an in-person, iPhone-first app.** These are inferred, not taken from any one tool:
- General
- 1:1
- Lecture/class (student tools; not offered by mainstream meeting tools)
- User or customer interview
- Sales/discovery (BANT)
- Stand-up / team sync
- Candidate interview
- Brainstorm, then "Write a brief" (Granola recipe)
