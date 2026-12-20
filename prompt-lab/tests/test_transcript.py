import transcript as tr


def test_parses_timestamped_speaker_lines():
    segs = tr.from_text("[00:00:04] Speaker 1: Hello there\n\n[01:02] Priya: Second line\nplain line")
    assert [s.speaker for s in segs] == ["Speaker 1", "Priya", None]
    assert segs[0].start == 4 and segs[1].start == 62 and segs[2].start is None
    assert segs[0].end == 62  # filled from next segment
    assert segs[0].block_text() == "[00:00:04] Speaker 1: Hello there"
    assert [s.idx for s in segs] == [0, 1, 2]


def test_deepgram_utterances():
    data = {"results": {"utterances": [
        {"start": 1.5, "end": 3.0, "speaker": 0, "transcript": "Hi"},
        {"start": 3.2, "end": 5.0, "speaker": 1, "transcript": "Hello"},
        {"start": 5.2, "end": 5.4, "speaker": 1, "transcript": "  "},
    ]}}
    segs = tr.from_json(data)
    assert [(s.speaker, s.text) for s in segs] == [("Speaker 1", "Hi"), ("Speaker 2", "Hello")]


def test_demo_sample_loads():
    segs = tr.load("samples/demo_meeting.txt")
    assert len(segs) == 29
    assert segs[-1].timestamp() == "00:02:37"
