"""Deterministic post-processing of Enhance output.

Why: models are unreliable at tagging which lines are the user's. Like Yogurt's desktop `markMine()`,
we decide it by word overlap instead, and we guarantee that every line the user typed survives.

Pipeline:
  lines_from_response(content)  -> [NoteLine(text, citations={segment idx,...})]
  reconcile(lines, user_notes, transcript=…)  -> Result (final [noted]/[ai] tags, restored user lines, stats)
  to_markdown / to_html         -> outputs with timestamp chips
"""
from __future__ import annotations

import re
from datetime import date, timedelta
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


# ---------- unsupported details (invented numbers, dates, owners) ----------
# An AI line that mentions a number, month, weekday or owner name found nowhere in the transcript or
# the user's notes is flagged "unsupported" so the UI can say "double-check". Same rules in
# web/js/postprocess.js and PostProcess.swift (parity vectors check all three).

_MONTHS = {"january": "jan", "february": "feb", "march": "mar", "april": "apr", "may": "may", "june": "jun",
           "july": "jul", "august": "aug", "september": "sep", "october": "oct", "november": "nov", "december": "dec"}
_MONTH_ABBR = {"jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec"}
_WEEKDAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
_NUMBER_WORDS = {w: str(i) for i, w in enumerate(
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen "
    "seventeen eighteen nineteen twenty".split())}
_NUMBER_WORDS.update({"thirty": "30", "forty": "40", "fifty": "50", "sixty": "60", "seventy": "70", "eighty": "80", "ninety": "90"})
_NOT_OWNERS = {"me", "i", "we", "us", "you", "team", "everyone", "all", "owner unclear", "unclear", "unassigned", "tbd",
               "decision", "decided", "note", "update", "question", "risk", "context", "status", "next", "action", "todo"}
_WORD = re.compile(r"[^\W_]+")
_ACTION_HEADING = re.compile(r"^(?:.*?(?:&|\band)\s+)?(action items?|next steps?|commitments?|follow[- ]?ups?|to-?dos?|tasks?)\b", re.I)
_OWNER = re.compile(r"^\**([A-Z][^\W\d_]*(?: [A-Z][^\W\d_]*){0,2})\**\s*:\s+\S")


def _words(text: str) -> list[str]:
    return _WORD.findall(text.lower())


def detail_tokens(text: str, *, spoken: bool = False) -> set[str]:
    """Numbers ("1,200" → "1200", "20th" → "20"), months ("m:jan") and weekdays ("d:friday") in text.
    spoken=True also reads number words ("twenty" → "20"); used for the transcript, never for AI lines."""
    out: set[str] = set()
    low = text.lower()
    for n in re.findall(r"\d+(?:[.,]\d+)*", low):
        out.add(n.replace(",", ""))
    words = _words(low)
    for i, w in enumerate(words):
        if w in _MONTHS:
            # "may" is usually the verb: only a month next to a number ("May 5", "5 May")
            near_digit = (i + 1 < len(words) and words[i + 1][:1].isdigit()) or (i > 0 and words[i - 1][:1].isdigit())
            if w != "may" or near_digit:
                out.add("m:" + _MONTHS[w])
        elif w in _MONTH_ABBR and ((i + 1 < len(words) and words[i + 1][:1].isdigit()) or (i > 0 and words[i - 1][:1].isdigit())):
            out.add("m:" + w[:3])
        elif w in _WEEKDAYS:
            out.add("d:" + w)
        elif spoken and w in _NUMBER_WORDS:
            out.add(_NUMBER_WORDS[w])
    return out


def owner_of(body: str) -> str | None:
    """"Marcus: fix the crash" → "Marcus" (a capitalised name of up to 3 words), else None."""
    m = _OWNER.match(body.strip())
    if not m or m.group(1).lower() in _NOT_OWNERS:
        return None
    return m.group(1)


def transcript_text(segments) -> str:
    """The transcript as one string ("Speaker 1: text" per line) for unsupported_details / reconcile."""
    out = []
    for seg in segments:
        speaker = seg.get("speaker") if isinstance(seg, dict) else seg.speaker
        text = seg["text"] if isinstance(seg, dict) else seg.text
        out.append(f"{speaker}: {text}" if speaker else text)
    return "\n".join(out)


_RELATIVE_DAYS = {"today": 0, "tonight": 0, "tomorrow": 1, "yesterday": -1}
_MONTH_KEYS = ("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")
DATE_WINDOW = (-14, 42)   # days around the meeting in which "Friday" may be resolved to a real date


def resolved_dates(transcript: str, meeting_date: str | None) -> list[tuple[str, str, str]]:
    """The prompt tells the AI to turn "Friday" / "tomorrow" into real dates using the meeting date.
    Returns (day, "m:mon", year) for the meeting date itself, for today/tomorrow/yesterday if said, and
    for every date in DATE_WINDOW whose weekday was said, so those resolved dates aren't flagged."""
    m = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", (meeting_date or "").strip())
    if not m:
        return []
    try:
        base = date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    except ValueError:
        return []
    said = set(_words(transcript))
    days = {base}
    days.update(base + timedelta(days=off) for w, off in _RELATIVE_DAYS.items() if w in said)
    for off in range(DATE_WINDOW[0], DATE_WINDOW[1] + 1):
        d = base + timedelta(days=off)
        if _WEEKDAYS[d.weekday()] in said:
            days.add(d)
    return sorted((str(d.day), "m:" + _MONTH_KEYS[d.month - 1], str(d.year)) for d in days)


def unsupported_details(body: str, transcript: str, notes: str = "", *, check_owner: bool = False,
                        meeting_date: str | None = None) -> list[str]:
    """Details in an AI line that appear nowhere in the transcript or notes, e.g. ["23", "m:jan", "owner:Sam"].
    check_owner: the line is in an action-items section, so "Sam: …" names an owner who must exist.
    meeting_date ("YYYY-MM-DD"): a day + month pair in the line that is the real date of a weekday or
    "tomorrow" said in the transcript is supported (the AI was told to write absolute dates)."""
    hay = transcript + "\n" + notes
    body_tokens = detail_tokens(body)
    missing_set = body_tokens - detail_tokens(hay, spoken=True)
    for day, month, year in resolved_dates(transcript, meeting_date):
        if day in body_tokens and month in body_tokens:
            missing_set -= {day, month, year}
    missing = sorted(missing_set)
    owner = owner_of(body) if check_owner else None
    if owner and not set(_words(owner)) <= set(_words(hay)):
        missing.append("owner:" + owner)
    return missing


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


def reconcile(lines: list[NoteLine], user_notes: str, *, have_citations: bool = True,
              transcript: str | None = None, meeting_date: str | None = None) -> Result:
    """transcript (all segment text, with speakers) enables the "unsupported" check; None skips it.
    meeting_date ("YYYY-MM-DD") lets that check accept dates the AI resolved from "Friday" etc."""
    users = user_note_lines(user_notes)
    covered = [False] * len(users)
    # A user line that a model-tagged [noted] line matches is reserved for that line, so an earlier
    # [ai] line repeating its words can't claim it first.
    parsed = [parse_line(nl) for nl in lines]
    reserved = [any(p.kind == "noted" and coverage(u, p.body) >= OVERLAP_NOTED for p in parsed) for u in users]
    out: list[OutLine] = []
    retag_to_noted = retag_to_ai = 0
    in_actions = False

    for nl in lines:
        ol = parse_line(nl)
        if ol.kind == "heading":
            in_actions = bool(_ACTION_HEADING.match(ol.body.lstrip("#").strip().strip("*")))
            # A heading the user typed ("## Pricing") that the notes kept as a section counts as preserved.
            for i, u in enumerate(users):
                if not covered[i] and coverage(u, ol.body) >= OVERLAP_NOTED:
                    covered[i] = True
        if ol.kind in ("noted", "ai", "text"):
            # Each user line makes at most one AI line "theirs": once a note is matched (or kept as a
            # heading), later AI lines that repeat its words stay AI. Lines the model tagged [noted] may
            # still match a covered note.
            best_i, best = -1, 0.0
            for i, u in enumerate(users):
                if (covered[i] or reserved[i]) and ol.kind != "noted":
                    continue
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
            if ol.kind == "ai" and transcript is not None \
                    and unsupported_details(ol.body, transcript, user_notes, check_owner=in_actions,
                                        meeting_date=meeting_date):
                ol.flags.append("unsupported")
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
        "ai_unsupported": sum(1 for l in ai if "unsupported" in l.flags),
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
