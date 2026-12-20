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


def auto_select(title: str) -> str:
    """Pick a template from words in the meeting title (simple keyword match; 'general' if none)."""
    t = (title or "").lower()
    best, best_hits = "general", 0
    for tid, tpl in load_all().items():
        hits = sum(1 for h in tpl.get("auto_select_hints", []) if h in t)
        if hits > best_hits and tid != "general":
            best, best_hits = tid, hits
    return best


def render(tpl: dict) -> str:
    lines = [f'<template name="{escape(tpl["name"])}">', f"<purpose>{escape(tpl['purpose'])}</purpose>"]
    for s in tpl["sections"]:
        lines.append(f'<section title="{escape(s["title"])}">{escape(s["guidance"])}</section>')
    lines.append("</template>")
    return "\n".join(lines)
