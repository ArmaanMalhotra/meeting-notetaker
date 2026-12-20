import postprocess as pp
import transcript as tr


def cite(start, end=None):
    return {"type": "content_block_location", "start_block_index": start,
            "end_block_index": end if end is not None else start + 1, "cited_text": "x", "document_index": 0}


def fake_response():
    # Claude splits cited text into separate text blocks; uncited glue text sits between them.
    return [
        {"type": "thinking", "thinking": ""},
        {"type": "text", "text": "## Status by project\n- [noted] Launch date confirmed: "},
        {"type": "text", "text": "moved from Jan 13 to Jan 20", "citations": [cite(4), cite(5)]},
        {"type": "text", "text": "\n- [ai] Beta at "},
        {"type": "text", "text": "412 testers", "citations": [cite(10)]},
        {"type": "text", "text": "\n- [ai] Crash rate figures and the Android fix\n- [ai] We should totally do Product Hunt\n"
                                 "- [noted] Marcus will fix android crash\n\n## Decisions\n- [ai] Nothing noted.\n"},
    ]


def test_lines_and_citations():
    lines = pp.lines_from_response(fake_response())
    assert lines[0].text == "## Status by project"
    assert lines[1].text == "- [noted] Launch date confirmed: moved from Jan 13 to Jan 20"
    assert lines[1].citations == {4, 5}
    assert lines[2].citations == {10}
    assert lines[3].citations == set()


def test_citation_range_end_exclusive():
    assert pp.citation_segments(cite(3, 6)) == {3, 4, 5}
    assert pp.citation_segments({"type": "char_location"}) == set()


def test_reconcile_tags_and_restores():
    notes = "launch date?\nbudget 10K\ncrash rate\nmarcus android fix\n"
    res = pp.reconcile(pp.lines_from_response(fake_response()), notes)
    kinds = {l.body: l.kind for l in res.lines if l.kind in ("noted", "ai")}
    # model said [ai] but it covers the user's "crash rate" line → retagged as the user's
    assert kinds["Crash rate figures and the Android fix"] == "noted"
    assert kinds["Beta at 412 testers"] == "ai"
    # "budget 10K" was dropped by the model → restored
    restored = [l for l in res.lines if "restored" in l.flags]
    assert [l.body for l in restored] == ["budget 10K"]
    s = res.stats
    assert s["user_lines"] == 4 and s["user_lines_preserved"] == 3 and s["user_lines_restored"] == 1
    # uncited AI line is flagged; "Nothing noted." is not
    flagged = [l.body for l in res.lines if "uncited" in l.flags]
    assert flagged == ["We should totally do Product Hunt"]
    assert s["retagged_ai_to_noted"] >= 1


def test_claimed_note_without_overlap_becomes_ai():
    lines = [pp.NoteLine("- [noted] Completely unrelated invention", {1})]
    res = pp.reconcile(lines, "budget 10K")
    line = next(l for l in res.lines if l.body == "Completely unrelated invention")
    assert line.kind == "ai" and "claimed-as-user-note" in line.flags


def test_label_lines_ignored():
    assert pp.user_note_lines("Agenda\n- confirm launch date\n# Questions:\n") == ["confirm launch date"]


def test_render_markdown_and_html():
    segs = tr.load("samples/demo_meeting.txt")
    res = pp.reconcile(pp.lines_from_response(fake_response()), "launch date?")
    md = pp.to_markdown(res, segs)
    assert "- [noted] Launch date confirmed: moved from Jan 13 to Jan 20 [00:00:32] [00:00:41]" in md
    assert "[ai]" not in pp.to_markdown(res, segs, tagged=False)
    html = pp.to_html(res, segs, title="T")
    assert 'href="#seg-4"' in html and 'id="seg-28"' in html and 'class="line ai"' in html


# ---------- unsupported details (invented numbers / dates / owners) ----------

T = ("Speaker 1: Launch moves to January 20th. Marcus will fix the crash by Friday.\n"
     "Speaker 2: We have twelve testers and a 1.8 percent crash rate. Budget is 10K.")


def test_unsupported_details_numbers_dates():
    assert pp.unsupported_details("Launch on Jan 20", T) == []
    assert pp.unsupported_details("Launch on Jan 23", T) == ["23"]
    assert pp.unsupported_details("12 testers, 1.8% crash rate", T) == []          # spoken "twelve" counts
    assert pp.unsupported_details("Budget $15K", T) == ["15"]
    assert pp.unsupported_details("Due Thursday", T) == ["d:thursday"]
    assert pp.unsupported_details("Ship by March 3", T) == ["3", "m:mar"]
    assert pp.unsupported_details("May we ship?", T) == []                           # "may" the verb
    assert pp.unsupported_details("Budget $15K", T, "budget 15K?") == []            # the user's notes count too


def test_unsupported_owner_only_in_action_items():
    assert pp.unsupported_details("Sam: fix crash", T, check_owner=True) == ["owner:Sam"]
    assert pp.unsupported_details("Marcus: fix crash (by Friday)", T, check_owner=True) == []
    assert pp.unsupported_details("Owner unclear: book venue", T, check_owner=True) == []
    assert pp.unsupported_details("Sam: fix crash", T) == []


def test_reconcile_flags_unsupported():
    lines = [pp.NoteLine("## Topics"), pp.NoteLine("- [ai] Launch on Jan 23", {0}),
             pp.NoteLine("## Action items"), pp.NoteLine("- [ai] Sam: send the deck", {1}),
             pp.NoteLine("- [ai] Marcus: fix the crash (by Friday)", {1})]
    r = pp.reconcile(lines, "", transcript=T)
    flags = {l.body: l.flags for l in r.lines if l.kind == "ai"}
    assert flags == {"Launch on Jan 23": ["unsupported"], "Sam: send the deck": ["unsupported"],
                     "Marcus: fix the crash (by Friday)": []}
    assert r.stats["ai_unsupported"] == 2
    assert pp.reconcile(lines, "").stats["ai_unsupported"] == 0                      # no transcript → no check


def test_transcript_text():
    assert pp.transcript_text([{"speaker": "Speaker 1", "text": "Hi"}, {"speaker": None, "text": "Yo"}]) == "Speaker 1: Hi\nYo"


def test_resolved_dates_are_supported():
    """The prompt asks for absolute dates; "by Friday 18 Dec" for a meeting on Tue 15 Dec that mentions
    Friday must not be flagged, but a date matching no weekday that was said still is."""
    t = "Speaker 2: I'll fix the Android login crash by this Friday.\nSpeaker 1: See you tomorrow."
    assert pp.unsupported_details("Fix crash (by Friday 18 Dec)", t, meeting_date="2026-12-15") == []
    assert pp.unsupported_details("Fix crash (by Friday, December 18th, 2026)", t, meeting_date="2026-12-15") == []
    assert pp.unsupported_details("Call on 16 Dec", t, meeting_date="2026-12-15") == []        # tomorrow
    assert pp.unsupported_details("Fix crash (by Friday 18 Dec)", t) == ["18", "m:dec"]       # no meeting date
    assert pp.unsupported_details("Ship on 19 Dec", t, meeting_date="2026-12-15") == ["19", "m:dec"]
    assert pp.unsupported_details("Fix crash (by 18)", t, meeting_date="2026-12-15") == ["18"]  # day alone isn't a date
    assert pp.unsupported_details("Ship 18 Dec", t, meeting_date="not a date") == ["18", "m:dec"]
    assert pp.resolved_dates("see you tomorrow", "2026-12-31") == [("1", "m:jan", "2027"), ("31", "m:dec", "2026")]


def test_month_abbreviation_after_number():
    assert "m:dec" in pp.detail_tokens("by 18 Dec")
    assert "m:dec" in pp.detail_tokens("Dec 18")
    assert "m:dec" not in pp.detail_tokens("the dec was close")
