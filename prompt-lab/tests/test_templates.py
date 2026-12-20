import json
from pathlib import Path

import templates as t

VECTORS = json.loads((Path(__file__).parent / "autoselect_vectors.json").read_text())["cases"]


def test_all_templates_valid():
    all_t = t.load_all()
    assert len(all_t) == 16
    for tid, tpl in all_t.items():
        assert tpl["id"] == tid and tpl["purpose"] and tpl["sections"]
        assert all(s["title"] and s["guidance"] for s in tpl["sections"])


def test_auto_select_shared_vectors():
    for c in VECTORS:
        assert t.auto_select(c["title"], c["transcript"]) == c["expected"], c


def test_auto_select_whole_words():
    assert t.has_hint("q3 board meeting", "board meeting")
    assert t.has_hint("two lectures", "lecture")
    assert not t.has_hint("client onboarding", "board")
    assert not t.has_hint("lectureship", "lecture")


def test_transcript_start():
    segs = [{"start": 10, "text": "a"}, {"start": 200, "text": "b"}, {"start": None, "text": "c"}]
    assert t.transcript_start(segs[:2]) == "a"
    assert t.transcript_start([{"start": None, "text": "c"}]) == "c"


def test_every_template_has_useful_hints():
    for tid, tpl in t.load_all().items():
        assert tpl["auto_select_hints"], tid
        assert all(h == h.lower().strip() for h in tpl["auto_select_hints"]), tid


def test_render_escapes():
    out = t.render({"name": "A&B", "purpose": "<x>", "sections": [{"title": "S", "guidance": "g"}]})
    assert "A&amp;B" in out and "&lt;x&gt;" in out
