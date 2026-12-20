"""Load transcripts into a list of Segments.

Supported inputs:
  * our JSON:      {"segments": [{"start": 12.3, "end": 15.0, "speaker": "Speaker 1", "text": "..."}]}
  * Deepgram JSON: the raw /v1/listen response (uses `results.utterances` when present)
  * text:          lines like "[00:12:34] Priya: text", "Priya: text", or plain lines
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, asdict
from pathlib import Path


@dataclass
class Segment:
    idx: int
    start: float | None  # seconds from the start of the recording
    end: float | None
    speaker: str | None
    text: str

    def timestamp(self) -> str:
        return format_ts(self.start)

    def block_text(self) -> str:
        """One citable block for Claude: "[00:12:34] Speaker 2: text"."""
        prefix = f"[{self.timestamp()}] " if self.start is not None else ""
        who = f"{self.speaker}: " if self.speaker else ""
        return f"{prefix}{who}{self.text}"


def format_ts(seconds: float | None) -> str:
    if seconds is None:
        return "--:--:--"
    s = int(seconds)
    return f"{s // 3600:02d}:{(s % 3600) // 60:02d}:{s % 60:02d}"


def parse_ts(ts: str) -> float:
    parts = [float(p) for p in ts.split(":")]
    while len(parts) < 3:
        parts.insert(0, 0.0)
    h, m, s = parts
    return h * 3600 + m * 60 + s


_LINE = re.compile(r"^\s*(?:\[(?P<ts>\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?)\]\s*)?(?:(?P<spk>[^:\[\]]{1,40}):\s+)?(?P<text>.+?)\s*$")


def from_text(raw: str) -> list[Segment]:
    segs: list[Segment] = []
    for line in raw.splitlines():
        if not line.strip():
            continue
        m = _LINE.match(line)
        if not m:
            continue
        ts = m.group("ts")
        segs.append(Segment(len(segs), parse_ts(ts) if ts else None, None,
                            (m.group("spk") or "").strip() or None, m.group("text")))
    # fill segment end times from the next segment's start
    for a, b in zip(segs, segs[1:]):
        if a.start is not None and b.start is not None:
            a.end = b.start
    return segs


def from_deepgram(data: dict) -> list[Segment]:
    results = data.get("results", {})
    utts = results.get("utterances")
    segs: list[Segment] = []
    if utts:
        for u in utts:
            spk = u.get("speaker")
            segs.append(Segment(len(segs), u.get("start"), u.get("end"),
                                f"Speaker {spk + 1}" if isinstance(spk, int) else None,
                                u.get("transcript", "").strip()))
        return [s for s in segs if s.text]
    # fallback: one block per paragraph of the first channel
    alt = results["channels"][0]["alternatives"][0]
    for p in alt.get("paragraphs", {}).get("paragraphs", []):
        text = " ".join(s["text"] for s in p.get("sentences", []))
        spk = p.get("speaker")
        segs.append(Segment(len(segs), p.get("start"), p.get("end"),
                            f"Speaker {spk + 1}" if isinstance(spk, int) else None, text))
    if not segs:
        segs.append(Segment(0, 0.0, None, None, alt.get("transcript", "")))
    return segs


def from_json(data: dict) -> list[Segment]:
    if "results" in data:
        return from_deepgram(data)
    return [Segment(i, s.get("start"), s.get("end"), s.get("speaker"), s["text"].strip())
            for i, s in enumerate(data["segments"]) if s.get("text", "").strip()]


def load(path: str | Path) -> list[Segment]:
    p = Path(path)
    raw = p.read_text(encoding="utf-8")
    if p.suffix.lower() == ".json":
        return from_json(json.loads(raw))
    return from_text(raw)


def save_json(segs: list[Segment], path: str | Path) -> None:
    Path(path).write_text(json.dumps({"segments": [asdict(s) for s in segs]}, indent=2), encoding="utf-8")
