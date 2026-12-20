"""Runs enhance.py end to end with a fake Claude (no network, no key)."""
import json
from types import SimpleNamespace

import claude_client
import enhance
from test_postprocess import fake_response


def fake_stream_enhance(request, **kwargs):
    assert request["messages"][0]["content"][0]["type"] == "document"
    usage = SimpleNamespace(input_tokens=100, output_tokens=50,
                            cache_creation_input_tokens=900, cache_read_input_tokens=0)
    return SimpleNamespace(content=fake_response(), usage=usage, model="fake", stop_reason="end_turn")


def test_cli_writes_outputs(tmp_path, monkeypatch):
    monkeypatch.setattr(claude_client, "stream_enhance", fake_stream_enhance)
    rc = enhance.main(["--transcript", "samples/demo_meeting.txt", "--notes", "samples/demo_notes_sparse.md",
                       "--title", "Launch planning sync", "--date", "2026-12-15", "--profile", "none.json",
                       "--out", str(tmp_path)])
    assert rc == 0
    run = next(tmp_path.iterdir())
    names = {p.name for p in run.iterdir()}
    assert {"notes.md", "notes.tagged.md", "notes.html", "transcript.json", "run.json"} <= names
    meta = json.loads((run / "run.json").read_text())
    assert meta["template"] == "team_sync"          # auto-selected from "sync" in the title
    assert meta["stats"]["user_lines_restored"] == 1
    assert "From your notes" in (run / "notes.tagged.md").read_text()
