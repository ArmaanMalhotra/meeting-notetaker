"""Assemble the Claude request for Enhance.

Layout (stable → volatile, so prompt caching works when you regenerate or switch templates):
  system   = prompts/enhance_system.md            (never changes)
  user[0]  = transcript document, one content block per segment, citations on, cache_control
  user[1]  = <meeting_context>, <user_notes>, <template>, final instruction
"""
from __future__ import annotations

from html import escape
from pathlib import Path

import templates as tpl_mod
from transcript import Segment

SYSTEM_PROMPT_PATH = Path(__file__).parent / "prompts" / "enhance_system.md"

FINAL_INSTRUCTION = (
    "Write the notes now, using the template above. "
    "Before you write each [ai] line, find the transcript segment that supports it."
)


def system_prompt(path: str | Path | None = None) -> str:
    """The live Enhance prompt, or another file (e.g. prompts/proposed/*.md) to try a variant."""
    return Path(path or SYSTEM_PROMPT_PATH).read_text(encoding="utf-8").strip()


def transcript_document(segments: list[Segment]) -> dict:
    """A custom-content document: each segment is one block, so citations point at whole segments
    (start_block_index → segment idx → timestamp)."""
    return {
        "type": "document",
        "source": {
            "type": "content",
            "content": [{"type": "text", "text": s.block_text()} for s in segments],
        },
        "title": "Meeting transcript",
        "citations": {"enabled": True},
        "cache_control": {"type": "ephemeral"},
    }


def context_block(title: str | None, date: str | None, attendees: list[str] | None,
                  profile: dict | None, vocabulary: list[str] | None = None) -> str:
    rows = []
    if title:
        rows.append(f"Title: {title}")
    if date:
        rows.append(f"Date: {date}")
    if attendees:
        rows.append("Attendees: " + ", ".join(attendees))
    if vocabulary:
        rows.append("Correct spellings: " + ", ".join(vocabulary))
    if profile:
        who = ", ".join(f"{k}: {v}" for k, v in profile.items() if v)
        if who:
            rows.append(f"The user: {who}")
    return "<meeting_context>\n" + escape("\n".join(rows) or "Unknown") + "\n</meeting_context>"


def build_request(segments: list[Segment], user_notes: str, template: dict, *,
                  title: str | None = None, date: str | None = None,
                  attendees: list[str] | None = None, profile: dict | None = None,
                  system_path: str | Path | None = None, vocabulary: list[str] | None = None) -> dict:
    """Return the kwargs (system + messages) for messages.create / messages.stream."""
    notes = user_notes.strip()
    tail = "\n\n".join([
        context_block(title, date, attendees, profile, vocabulary),
        "<user_notes>\n" + (escape(notes) if notes else "(The user wrote no notes.)") + "\n</user_notes>",
        tpl_mod.render(template),
        FINAL_INSTRUCTION,
    ])
    return {
        "system": system_prompt(system_path),
        "messages": [{
            "role": "user",
            "content": [transcript_document(segments), {"type": "text", "text": tail}],
        }],
    }
