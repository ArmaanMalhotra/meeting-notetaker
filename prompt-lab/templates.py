"""Load note templates (templates/*.json) and render them for the prompt."""
from __future__ import annotations

import json
from html import escape
from pathlib import Path

TEMPLATE_DIR = Path(__file__).parent / "templates"


def load_all() -> dict[str, dict]:
    return {p.stem: json.loads(p.read_text()) for p in sorted(TEMPLATE_DIR.glob("*.json"))}


def load(template_id: str) -> dict:
    templates = load_all()
    if template_id not in templates:
        raise SystemExit(f"Unknown template '{template_id}'. Choose from: {', '.join(templates)}")
    return templates[template_id]


# Auto-select: the same rules in web/js/app.js (autoSelectTemplate) and Templates.swift (autoSelect).
TRANSCRIPT_START_SECONDS = 180


def has_hint(text: str, hint: str) -> bool:
    """Whole-word (or whole-phrase) match, allowing a plural 's': 'lecture' matches 'lectures' but not 'lectureship'."""
    start = text.find(hint)
    while start >= 0:
        end = start + len(hint)
        before_ok = start == 0 or not text[start - 1].isalnum()
        if end < len(text) and text[end] == "s":
            end += 1
        after_ok = end >= len(text) or not text[end].isalnum()
        if before_ok and after_ok:
            return True
        start = text.find(hint, start + 1)
    return False


def auto_select(title: str, transcript_start: str = "") -> str:
    """Pick a template from the meeting title and the first few minutes of transcript.

    Each matched hint scores its number of words (so 'user interview' beats 'interview'); title matches
    count 3x. Needs a score of 2+, so one stray word in the transcript doesn't switch the template.
    Ties go to the alphabetically first id, so every platform agrees. 'general' if nothing matches.
    """
    t, x = (title or "").lower(), (transcript_start or "").lower()
    best, best_score = "general", 0
    for tid, tpl in sorted(load_all().items()):
        if tid == "general":
            continue
        score = 0
        for h in tpl.get("auto_select_hints", []):
            h = h.lower()
            w = len(h.split())
            score += 3 * w * has_hint(t, h) + w * has_hint(x, h)
        if score > best_score:
            best, best_score = tid, score
    return best if best_score >= 2 else "general"


def transcript_start(segments) -> str:
    """Text of the first few minutes, for auto_select. Accepts Segment objects or dicts."""
    out = []
    for i, s in enumerate(segments):
        start = s.get("start") if isinstance(s, dict) else s.start
        text = s["text"] if isinstance(s, dict) else s.text
        # Transcripts without timestamps: use the first 40 lines instead.
        if (start < TRANSCRIPT_START_SECONDS) if start is not None else i < 40:
            out.append(text)
    return " ".join(out)


def render(tpl: dict) -> str:
    lines = [f'<template name="{escape(tpl["name"])}">', f"<purpose>{escape(tpl['purpose'])}</purpose>"]
    for s in tpl["sections"]:
        lines.append(f'<section title="{escape(s["title"])}">{escape(s["guidance"])}</section>')
    lines.append("</template>")
    return "\n".join(lines)
