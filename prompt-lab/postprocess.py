"""Deterministic post-processing of Enhance output.

Why: models are unreliable at tagging which lines are the user's. Like Yogurt's desktop `markMine()`,
we decide it by word overlap instead, and we guarantee that every line the user typed survives.

Pipeline:
  lines_from_response(content)  -> [NoteLine(text, citations={segment idx,...})]
  reconcile(lines, user_notes)  -> Result (final [noted]/[ai] tags, restored user lines, stats)
  to_markdown / to_html         -> outputs with timestamp chips
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from html import escape

from transcript import Segment, format_ts

OVERLAP_NOTED = 0.6   # a line "is" a user line if it covers ≥60% of that user line's words
OVERLAP_WEAK = 0.3    # a model-claimed [noted] line below this overlap is really AI text

_STOP = set("a an the and or of to in on for with at by is are was were be it this that as from we i you they he she our".split())
_TAG = re.compile(r"^(?P<indent>\s*)(?:(?P<b1>[-*+]|\d+[.)])\s+)?\[(?P<tag>noted|ai)\]\s*(?:(?P<b2>[-*+])\s+)?(?P<body>.*)$", re.I)
# a bullet needs whitespace after it, so "1.5M revenue" is not mistaken for a numbered item
_BULLET = re.compile(r"^\s*(?:(?:[-*+•]|\d+[.)])\s+|#+\s*)")


@dataclass
class NoteLine:
    text: str
    citations: set[int] = field(default_factory=set)


@dataclass
class OutLine:
    kind: str            # "heading" | "noted" | "ai" | "blank" | "text"
    body: str
    indent: str = ""
    bullet: bool = False
    citations: list[int] = field(default_factory=list)
    flags: list[str] = field(default_factory=list)


@dataclass
class Result:
    lines: list[OutLine]
    stats: dict


# ---------- response → lines ----------

def _get(obj, name, default=None):
    return obj.get(name, default) if isinstance(obj, dict) else getattr(obj, name, default)


def citation_segments(citation) -> set[int]:
    if _get(citation, "type") != "content_block_location":
        return set()
    start = _get(citation, "start_block_index")
    end = _get(citation, "end_block_index", start)
    if start is None:
        return set()
    end = end if end is not None and end > start else start + 1  # end index is exclusive
    return set(range(start, end))


def lines_from_response(content) -> list[NoteLine]:
    """Join the response's text blocks into lines, attaching each block's citations to the
    line(s) its text lands on."""
    lines: list[NoteLine] = [NoteLine("")]
    for block in content or []:
        if _get(block, "type") != "text":
            continue
        cites: set[int] = set()
        for c in _get(block, "citations") or []:
            cites |= citation_segments(c)
        parts = (_get(block, "text") or "").split("\n")
        for i, part in enumerate(parts):
            if i > 0:
                lines.append(NoteLine(""))
            lines[-1].text += part
            # an empty cited block with no newline still belongs to the line it sits on
            if cites and (part.strip() or len(parts) == 1):
                lines[-1].citations |= cites
        # a cited block that ends exactly at a newline still belongs to the line it ended on
        if cites and len(parts) > 1 and not parts[-1].strip() and len(lines) >= 2:
            lines[-2].citations |= cites
    while lines and not lines[-1].text.strip():
        lines.pop()
    return lines


# ---------- user notes ----------

def tokens(text: str) -> set[str]:
    return {t for t in re.findall(r"[a-z0-9%]+", text.lower()) if t not in _STOP}


_LABEL_ONLY = {"agenda", "notes", "todo", "to do", "questions", "my notes", "prep"}


def user_note_lines(notes: str) -> list[str]:
    """The user's meaningful lines (bullets/heading marks stripped; bare labels like 'Agenda' skipped)."""
    out = []
    for raw in (notes or "").splitlines():
        line = _BULLET.sub("", raw).strip()
        if line and tokens(line) and line.lower().rstrip(":") not in _LABEL_ONLY:
            out.append(line)
    return out


def coverage(user_line: str, out_line: str) -> float:
    u = tokens(user_line)
    return len(u & tokens(out_line)) / len(u) if u else 0.0


# ---------- reconcile ----------

def parse_line(nl: NoteLine) -> OutLine:
    text = nl.text.rstrip()
    if not text.strip():
        return OutLine("blank", "")
    if text.lstrip().startswith("#"):
        return OutLine("heading", text.strip())
    m = _TAG.match(text)
    if m:
        return OutLine(m.group("tag").lower(), m.group("body").strip(), m.group("indent") or "",
                       bool(m.group("b1") or m.group("b2")), sorted(nl.citations))
    bullet = bool(re.match(r"^\s*(?:[-*+]|\d+[.)])\s+", text))
    body = re.sub(r"^\s*(?:[-*+]|\d+[.)])\s+", "", text)
    indent = re.match(r"^\s*", text).group(0)
    return OutLine("text", body.strip(), indent, bullet, sorted(nl.citations))


def reconcile(lines: list[NoteLine], user_notes: str, *, have_citations: bool = True) -> Result:
    users = user_note_lines(user_notes)
    covered = [False] * len(users)
    out: list[OutLine] = []
    retag_to_noted = retag_to_ai = 0

    for nl in lines:
        ol = parse_line(nl)
        if ol.kind == "heading":
            # A heading the user typed ("## Pricing") that the notes kept as a section counts as preserved.
            for i, u in enumerate(users):
                if not covered[i] and coverage(u, ol.body) >= OVERLAP_NOTED:
                    covered[i] = True
        if ol.kind in ("noted", "ai", "text"):
            best_i, best = -1, 0.0
            for i, u in enumerate(users):
                c = coverage(u, ol.body)
                if c > best:
                    best_i, best = i, c
            if best >= OVERLAP_NOTED:
                covered[best_i] = True
                if ol.kind != "noted":
                    retag_to_noted += 1
                ol.kind = "noted"
            elif ol.kind == "noted" and best < OVERLAP_WEAK:
                ol.kind = "ai"
                retag_to_ai += 1
                ol.flags.append("claimed-as-user-note")
            elif ol.kind == "text":
                ol.kind = "ai"
                ol.flags.append("untagged")
            if ol.kind == "ai" and have_citations and not ol.citations \
                    and not ol.body.lower().startswith("nothing noted"):
                ol.flags.append("uncited")
        out.append(ol)

    missing = [u for u, ok in zip(users, covered) if not ok]
    if missing:
        out += [OutLine("blank", ""), OutLine("heading", "## From your notes")]
        out += [OutLine("noted", u, bullet=True, flags=["restored"]) for u in missing]

    ai = [l for l in out if l.kind == "ai"]
    stats = {
        "user_lines": len(users),
        "user_lines_preserved": sum(covered),
        "user_lines_restored": len(missing),
        "noted_lines": sum(1 for l in out if l.kind == "noted"),
        "ai_lines": len(ai),
        "ai_uncited": sum(1 for l in ai if "uncited" in l.flags),
        "retagged_ai_to_noted": retag_to_noted,
        "retagged_noted_to_ai": retag_to_ai,
        "headings": [l.body.lstrip("# ").strip() for l in out if l.kind == "heading"],
    }
    return Result(out, stats)


# ---------- rendering ----------

def _chips(cites: list[int], segments: list[Segment]) -> list[str]:
    return [format_ts(segments[i].start) for i in cites if 0 <= i < len(segments)]


def to_markdown(result: Result, segments: list[Segment], *, tagged: bool = True) -> str:
    out = []
    for l in result.lines:
        if l.kind == "blank":
            out.append("")
        elif l.kind == "heading":
            out.append(l.body)
        else:
            tag = f"[{l.kind}] " if tagged else ""
            chips = "".join(f" [{t}]" for t in _chips(l.citations, segments))
            prefix = l.indent + ("- " if l.bullet else "")
            out.append(f"{prefix}{tag}{l.body}{chips}")
    return "\n".join(out).strip() + "\n"


def _inline(md: str) -> str:
    s = escape(md)
    s = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", s)
    return re.sub(r"(?<!\*)\*(?!\*)(.+?)\*", r"<i>\1</i>", s)


def to_html(result: Result, segments: list[Segment], *, title: str = "Enhanced notes") -> str:
    body = []
    for l in result.lines:
        if l.kind == "blank":
            continue
        if l.kind == "heading":
            level = min(len(l.body) - len(l.body.lstrip("#")), 4) or 2
            body.append(f"<h{level}>{_inline(l.body.lstrip('# '))}</h{level}>")
            continue
        chips = "".join(
            f'<a class="chip" href="#seg-{i}" title="{escape(segments[i].text[:200])}">{format_ts(segments[i].start)}</a>'
            for i in l.citations if 0 <= i < len(segments))
        flags = "".join(f'<span class="flag">{f}</span>' for f in l.flags)
        pad = len(l.indent.replace("\t", "  ")) * 8
        body.append(f'<div class="line {l.kind}" style="margin-left:{pad}px">'
                    f'{"• " if l.bullet else ""}{_inline(l.body)}{chips}{flags}</div>')
    transcript = "".join(
        f'<div id="seg-{s.idx}" class="seg"><span class="ts">{s.timestamp()}</span> '
        f'<b>{escape(s.speaker or "")}</b> {escape(s.text)}</div>' for s in segments)
    return f"""<!doctype html><meta charset="utf-8"><title>{escape(title)}</title>
<style>
body{{font:16px/1.5 -apple-system,system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 16px;color:#111}}
h2{{margin-top:28px;font-size:19px}} h3{{font-size:16px}}
.line{{margin:4px 0}} .noted{{color:#111}} .ai{{color:#7a7a7a}}
.chip{{font-size:11px;background:#eef2ff;color:#3346c8;border-radius:8px;padding:1px 6px;margin-left:6px;text-decoration:none}}
.flag{{font-size:11px;background:#fff1e6;color:#b4530f;border-radius:8px;padding:1px 6px;margin-left:6px}}
details{{margin-top:40px}} .seg{{margin:3px 0;font-size:14px}} .seg:target{{background:#fff7c2}}
.ts{{color:#888;font-family:ui-monospace,monospace;font-size:12px}}
.legend{{font-size:13px;color:#666}}
</style>
<h1>{escape(title)}</h1>
<p class="legend">Black = your notes · <span style="color:#7a7a7a">grey = added by AI</span> · blue chips jump to the transcript</p>
{''.join(body)}
<details><summary>Transcript ({len(segments)} segments)</summary>{transcript}</details>
"""
