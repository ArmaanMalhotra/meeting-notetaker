"""LLM-as-judge for Enhance output (structured outputs) + deterministic checks.

Rubric (see eval/RUBRIC.md): faithfulness, completeness vs hand-written key facts, conciseness,
owners & dates, must-not violations. Deterministic: user lines preserved, uncited AI lines,
AI lines with unsupported details, length, banned generic headings, template sections in order,
and per-case expect_phrases / forbid_phrases.
"""
from __future__ import annotations

from pydantic import BaseModel

BANNED_HEADINGS = {"discussion", "updates", "summary", "overview", "notes", "introduction", "conclusion"}

JUDGE_MODEL = "claude-opus-5-5"


class Criterion(BaseModel):
    score: int          # 1 (bad) … 5 (excellent)
    reasons: str


class JudgeResult(BaseModel):
    faithfulness: Criterion
    unsupported_claims: list[str]
    key_facts_captured: list[int]   # 1-based indices into the key-facts list
    completeness: Criterion
    conciseness: Criterion
    owners_and_dates: Criterion
    must_not_violations: list[str]
    overall: int        # 1 … 5
    one_line_verdict: str


JUDGE_SYSTEM = """You grade AI-written meeting notes strictly and fairly. You are given the meeting transcript, the
user's own rough notes, a numbered list of key facts a good set of notes must capture, a list of
things the notes must not do, and the notes to grade. Lines tagged [noted] came from the user's notes;
lines tagged [ai] were added by the AI and must be supported by the transcript.

Score each criterion from 1 (bad) to 5 (excellent):
- faithfulness: every [ai] line is supported by the transcript; figures, names and dates exact; guesses kept as guesses. List every unsupported or distorted claim in unsupported_claims.
- completeness: how many key facts are captured (list their numbers in key_facts_captured).
- conciseness: substance over filler; no meta-commentary ("X was discussed"), no recap sections, no small talk.
- owners_and_dates: action items only for explicit commitments, correct owners, relative dates resolved correctly against the meeting date, no invented dates.
List any must-not items the notes do in must_not_violations (quote the item).
overall: your holistic 1-5 judgement of whether the user would trust and use these notes."""


def judge(transcript_text: str, user_notes: str, key_facts: list[str], must_not: list[str],
          notes_md: str, *, extra: str = "", meeting_date: str | None = None,
          model: str = JUDGE_MODEL) -> JudgeResult:
    import anthropic
    client = anthropic.Anthropic()
    facts = "\n".join(f"{i}. {f}" for i, f in enumerate(key_facts, 1)) or "(none provided)"
    musts = "\n".join(f"- {m}" for m in must_not) or "(none)"
    prompt = (
        f"<meeting_date>{meeting_date or 'unknown'}</meeting_date>\n"
        f"<transcript>\n{transcript_text}\n</transcript>\n"
        f"<user_notes>\n{user_notes.strip() or '(none)'}\n</user_notes>\n"
        f"<key_facts>\n{facts}\n</key_facts>\n<must_not>\n{musts}\n</must_not>\n"
        + (f"<grader_notes>\n{extra}\n</grader_notes>\n" if extra else "")
        + f"<notes_to_grade>\n{notes_md}\n</notes_to_grade>\n\nGrade the notes."
    )
    response = client.messages.parse(
        model=model,
        max_tokens=16000,
        system=JUDGE_SYSTEM,
        messages=[{"role": "user", "content": prompt}],
        output_format=JudgeResult,
    )
    if response.stop_reason == "refusal":
        raise RuntimeError("Judge declined to grade this case.")
    return response.parsed_output


def phrase_checks(notes_md: str, case: dict) -> dict:
    """Cheap, exact checks a case can ask for: phrases that must appear (e.g. "Transcript suggests" when the
    user's notes contradict the transcript) and phrases that must not (e.g. an injected instruction)."""
    low = (notes_md or "").lower()
    expect = case.get("expect_phrases", [])
    return {
        "expected_phrases": f"{sum(p.lower() in low for p in expect)}/{len(expect)}" if expect else "",
        "forbidden_phrases_found": [p for p in case.get("forbid_phrases", []) if p.lower() in low],
    }


def deterministic_checks(stats: dict, template: dict, notes_md: str = "", case: dict | None = None,
                         minutes: float | None = None) -> dict:
    headings = [h.strip().lower() for h in stats.get("headings", [])]
    expected = [s["title"].lower() for s in template["sections"]]
    positions = [headings.index(t) for t in expected if t in headings]
    ai = stats.get("ai_lines", 0)
    return {
        "user_lines_preserved_by_model": f"{stats['user_lines_preserved']}/{stats['user_lines']}",
        "user_lines_restored": stats["user_lines_restored"],
        "ai_lines": ai,
        "ai_lines_per_10_min": round(ai / minutes * 10, 1) if minutes else "",
        "ai_uncited": stats["ai_uncited"],
        "ai_unsupported": stats.get("ai_unsupported", 0),
        "banned_headings": [h for h in headings if h in BANNED_HEADINGS],
        "template_sections_present": f"{len(positions)}/{len(expected)}",
        "template_sections_in_order": positions == sorted(positions),
        **phrase_checks(notes_md, case or {}),
    }
