#!/usr/bin/env python3
"""Generate post-processing parity vectors for the Swift port (ios/Packages/NotepadCore/Fixtures/parity.json).
Re-run after changing postprocess.py:  python tools/make_parity_vectors.py
Each case runs reconcile with the transcript, so the "unsupported" check is covered too."""
import json
import sys
from pathlib import Path

LAB = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(LAB))
import postprocess as pp  # noqa: E402
import transcript as tr   # noqa: E402

def cite(a, b=None):
    return {"type": "content_block_location", "start_block_index": a, "end_block_index": b if b is not None else a + 1}

CASES = [
    {"name": "basic_mixed", "notes": "launch date?\nbudget 10K\ncrash rate\nmarcus android fix\n", "blocks": [
        {"type": "text", "text": "## Status by project\n- [noted] Launch date confirmed: "},
        {"type": "text", "text": "moved from Jan 13 to Jan 20", "citations": [cite(4), cite(5)]},
        {"type": "text", "text": "\n- [ai] Beta at "},
        {"type": "text", "text": "412 testers", "citations": [cite(10)]},
        {"type": "text", "text": "\n- [ai] Crash rate figures and the Android fix\n- [ai] We should totally do Product Hunt\n"
                                 "- [noted] Marcus will fix android crash\n\n## Decisions\n- [ai] Nothing noted.\n"}]},
    {"name": "nested_and_variants", "notes": "Agenda\n- pricing decision\n- 1.5M revenue target\n## Questions:\n* ask about tablets\n", "blocks": [
        {"type": "text", "text": "## Pricing\n[ai] - Options: "},
        {"type": "text", "text": "$4.99 or $6.99 per month", "citations": [cite(19, 21)]},
        {"type": "text", "text": "\n  - [noted] Pricing decision still open\n1. [ai] Survey closes Wednesday"},
        {"type": "text", "text": " (Dec 16)", "citations": [cite(23)]},
        {"type": "text", "text": "\nUntagged line about revenue goals\n### Not covered\n- [noted] Ask about tablets\n- [noted] Hiring plan for Q2\n"}]},
    {"name": "no_notes", "notes": "", "blocks": [
        {"type": "text", "text": "## Topics\n- [ai] Launch moved to Jan 20"},
        {"type": "text", "text": "", "citations": [cite(4)]},
        {"type": "text", "text": "\n- [ai] Budget approved: "},
        {"type": "text", "text": "$15K", "citations": [cite(15)]},
        {"type": "text", "text": "\n"}]},
    # Invented details: a date and an owner that never appear in the transcript get flagged "unsupported".
    {"name": "unsupported_details", "notes": "budget 15K?\n", "blocks": [
        {"type": "text", "text": "## Topics\n- [ai] Public launch moved to January 20th"},
        {"type": "text", "text": "", "citations": [cite(8)]},
        {"type": "text", "text": "\n- [ai] Launch party on Jan 23"},
        {"type": "text", "text": "", "citations": [cite(8)]},
        {"type": "text", "text": "\n- [noted] Budget 15K? approved\n- [ai] May we ship early? Unclear.\n## Action items\n- [ai] Marcus: fix the Android login crash (by Friday)"},
        {"type": "text", "text": "", "citations": [cite(10)]},
        {"type": "text", "text": "\n- [ai] Sam: send the deck by Thursday"},
        {"type": "text", "text": "", "citations": [cite(10)]},
        {"type": "text", "text": "\n- [ai] Owner unclear: book the venue\n"}]},
    # Dates the AI resolved from "this Friday" / "next Tuesday" using the meeting date are supported;
    # a date that matches no weekday said in the meeting is still flagged.
    {"name": "resolved_dates", "notes": "", "meeting_date": "2026-12-15", "blocks": [
        {"type": "text", "text": "## Action items\n- [ai] Speaker 2: fix the Android login crash (by Friday 18 Dec)"},
        {"type": "text", "text": "", "citations": [cite(10)]},
        {"type": "text", "text": "\n- [ai] Priya: bring survey results (by Tuesday, December 22nd)"},
        {"type": "text", "text": "", "citations": [cite(26)]},
        {"type": "text", "text": "\n- [ai] Dana: final onboarding screens (by Monday, Dec 21)"},
        {"type": "text", "text": "", "citations": [cite(13)]},
        {"type": "text", "text": "\n- [ai] Survey closes 19 Dec"},
        {"type": "text", "text": "", "citations": [cite(24)]},
        {"type": "text", "text": "\n- [ai] Retro on 3 Feb 2027"},
        {"type": "text", "text": "", "citations": [cite(24)]},
        {"type": "text", "text": "\n"}]},
    # Owners are checked in combined headings like "Recommendation & next steps" too, not just "Action items".
    {"name": "combined_action_heading", "notes": "", "blocks": [
        {"type": "text", "text": "## Recommendation & next steps\n- [ai] Marcus: fix the Android login crash (by Friday)"},
        {"type": "text", "text": "", "citations": [cite(10)]},
        {"type": "text", "text": "\n- [ai] Sam: send the deck"},
        {"type": "text", "text": "", "citations": [cite(10)]},
        {"type": "text", "text": "\n## Questions to follow up\n- [ai] Sam: who owns pricing?\n"}]},
    # A short note claims one line, not every AI line that repeats its words: "crash rate" is kept as the
    # [noted] line; the AI lines below it mention "crash rate" but stay AI (grey).
    # And a note the model itself tagged [noted] later ("marcus android fix") is reserved for that line.
    {"name": "one_claim_per_note", "notes": "## Pricing\ncrash rate\nmarcus android fix\n", "blocks": [
        {"type": "text", "text": "## Risks\n- [ai] Marcus is fixing the Android crash by Friday"},
        {"type": "text", "text": "", "citations": [cite(10)]},
        {"type": "text", "text": "\n## Pricing\n- [ai] Pricing options: "},
        {"type": "text", "text": "$4.99 or $6.99", "citations": [cite(19, 21)]},
        {"type": "text", "text": "\n## Beta\n- [noted] crash rate\n  - [ai] Crash rate is 1.8 percent"},
        {"type": "text", "text": "", "citations": [cite(9)]},
        {"type": "text", "text": "\n  - [ai] Launch target crash rate: under 1 percent"},
        {"type": "text", "text": "", "citations": [cite(10)]},
        {"type": "text", "text": "\n## Action items\n- [noted] Marcus: android fix (by Friday)\n"}]},
    # The user's own headings become sections and count as preserved (Granola-style "fill my headings").
    {"name": "user_headings", "notes": "## Launch date\n## Budget\n- 10K?\n## Hiring plan\n", "blocks": [
        {"type": "text", "text": "## Launch date\n- [ai] Moved to Jan 20"},
        {"type": "text", "text": "", "citations": [cite(4)]},
        {"type": "text", "text": "\n## Budget\n- [noted] 10K? "},
        {"type": "text", "text": "Approved at $15K", "citations": [cite(15)]},
        {"type": "text", "text": "\n"}]},
]

segs = tr.load(LAB / "samples" / "demo_meeting.txt")
out = {"segments": [{"idx": s.idx, "start": s.start, "end": s.end, "speaker": s.speaker, "text": s.text} for s in segs], "cases": []}
for c in CASES:
    lines = pp.lines_from_response(c["blocks"])
    res = pp.reconcile(lines, c["notes"], transcript=pp.transcript_text(segs), meeting_date=c.get("meeting_date"))
    out["cases"].append({
        "name": c["name"], "notes": c["notes"], "meeting_date": c.get("meeting_date"),
        "blocks": [{"text": b["text"], "cited": sorted(set().union(*[pp.citation_segments(x) for x in b.get("citations", [])]) if b.get("citations") else set())} for b in c["blocks"]],
        "expected_markdown": pp.to_markdown(res, segs),
        "expected_user_lines": pp.user_note_lines(c["notes"]),
        "expected_stats": {k: v for k, v in res.stats.items() if k != "headings"},
        "expected_flags": [l.flags for l in res.lines],
    })
text = json.dumps(out, indent=2, ensure_ascii=False)
for dest in [LAB.parent / "ios" / "Packages" / "NotepadCore" / "Fixtures" / "parity.json",
             LAB.parent / "web" / "tests" / "parity.json"]:          # the web demo's JS port checks the same vectors
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(text)
    print(f"wrote {dest} ({len(out['cases'])} cases)")
