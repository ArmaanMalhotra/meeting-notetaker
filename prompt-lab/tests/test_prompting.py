import prompting
import templates
import transcript as tr


def test_request_shape():
    segs = tr.load("samples/demo_meeting.txt")
    req = prompting.build_request(segs, "budget 10K <b>", templates.load("team_sync"),
                                  title="Launch sync", date="2026-12-15", attendees=["Priya"],
                                  profile={"name": "Alex", "role": "Founder"})
    assert set(req) == {"system", "messages"}          # no sampling params (rejected on current models)
    assert "senior note-taker" in req["system"]
    doc, tail = req["messages"][0]["content"]
    assert doc["type"] == "document" and doc["source"]["type"] == "content"
    assert doc["citations"] == {"enabled": True}
    assert doc["cache_control"] == {"type": "ephemeral"}
    assert len(doc["source"]["content"]) == len(segs)
    assert doc["source"]["content"][0]["text"].startswith("[00:00:04] Speaker 1:")
    text = tail["text"]
    assert "Date: 2026-12-15" in text and "budget 10K &lt;b&gt;" in text
    assert '<section title="Status by project">' in text
    assert text.rstrip().endswith(prompting.FINAL_INSTRUCTION)


def test_empty_notes_message():
    segs = tr.from_text("[00:00:01] A: hi")
    req = prompting.build_request(segs, "  ", templates.load("general"))
    assert "(The user wrote no notes.)" in req["messages"][0]["content"][1]["text"]
