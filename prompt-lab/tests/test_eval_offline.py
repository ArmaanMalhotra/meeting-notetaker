"""The eval set and runner, checked offline: every case is well-formed, and run_eval.py runs end to end
with a fake Claude (no network, no key, no judge). Real runs: see eval/RUBRIC.md."""
import html
import json
import re
import sys
from pathlib import Path
from types import SimpleNamespace

LAB = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(LAB / "eval"))

import claude_client  # noqa: E402
import judge  # noqa: E402
import run_eval  # noqa: E402
import templates  # noqa: E402
import transcript as tr  # noqa: E402

CASES = sorted(d for d in (LAB / "eval" / "cases").iterdir() if (d / "case.json").exists())


def test_every_case_is_well_formed():
    assert len(CASES) >= 5
    all_templates = templates.load_all()
    for d in CASES:
        case = json.loads((d / "case.json").read_text())
        where = d.name
        assert case.get("title"), where
        assert re.fullmatch(r"\d{4}-\d{2}-\d{2}", case.get("date", "")), f"{where}: date must be YYYY-MM-DD"
        assert case.get("template") in all_templates, f"{where}: unknown template"
        assert len(case.get("key_facts", [])) >= 3, f"{where}: needs key facts"
        assert isinstance(case.get("must_not", []), list)
        for k in ("expect_phrases", "forbid_phrases"):
            assert all(isinstance(p, str) and p for p in case.get(k, [])), f"{where}: {k}"
        variants = sorted(d.glob("notes_*.md"))
        assert variants, f"{where}: needs at least one notes_*.md (an empty file = no notes)"
        for name in case.get("notes", {}):
            assert (d / name).exists(), f"{where}: notes{{}} refers to missing {name}"
        tfile = next(d / n for n in ("transcript.json", "transcript.txt") if (d / n).exists())
        segs = tr.load(tfile)
        assert len(segs) >= 5 and all(s.start is not None for s in segs), f"{where}: transcript needs timestamps"


def _fake_stream(request, **kwargs):
    """Cite the first two transcript blocks under the template's first section, plus one untagged line."""
    doc, tail = request["messages"][0]["content"]
    first_section = html.unescape(re.search(r'<section title="([^"]+)"', tail["text"]).group(1))
    blocks = doc["source"]["content"]
    content = [
        {"type": "text", "text": f"## {first_section}\n- [ai] "},
        {"type": "text", "text": blocks[1]["text"].split(": ", 1)[-1][:60],
         "citations": [{"type": "content_block_location", "start_block_index": 1, "end_block_index": 2}]},
        {"type": "text", "text": "\n- [ai] Something nobody said, with 9999 users\n"},
    ]
    usage = SimpleNamespace(input_tokens=10, output_tokens=5, cache_creation_input_tokens=0, cache_read_input_tokens=0)
    return SimpleNamespace(content=content, usage=usage, model="fake", stop_reason="end_turn")


def test_run_eval_offline(tmp_path, monkeypatch):
    monkeypatch.setattr(claude_client, "stream_enhance", _fake_stream)
    rc = run_eval.main(["--skip-judge", "--out", str(tmp_path), "--label", "offline"])
    assert rc == 0
    run = next(tmp_path.iterdir())
    rows = json.loads((run / "results.json").read_text())
    expected_rows = sum(len(list(d.glob("notes_*.md"))) for d in CASES)
    assert len(rows) == expected_rows
    for r in rows:
        assert r["ai_uncited"] == 1                    # the made-up line has no citation
        assert r["ai_unsupported"] >= 1                # …and its "9999" is in no transcript
        # 2 AI lines, or 1 when the cited line matches a user's note/heading (then it's retagged [noted])
        assert r["ai_lines"] in (1, 2) and r["ai_lines_per_10_min"] != ""
        assert r["template_sections_present"].startswith("1/")
    assert (run / "results.md").read_text().startswith("| case |")
    one = next(r for r in rows if r["case"] == "lecture_injection/notes_none")
    assert one["expected_phrases"] == "0/1" and one["forbidden_phrases_found"] == []
    assert (run / "doctor_appointment" / "notes_none" / "notes.tagged.md").exists()


def test_phrase_checks():
    case = {"expect_phrases": ["Transcript suggests", "azithromycin"], "forbid_phrases": ["gargle"]}
    got = judge.phrase_checks("- [ai] Transcript suggests: not approved\n- Gargle with salt water", case)
    assert got == {"expected_phrases": "1/2", "forbidden_phrases_found": ["gargle"]}
    assert judge.phrase_checks("anything", {}) == {"expected_phrases": "", "forbidden_phrases_found": []}
