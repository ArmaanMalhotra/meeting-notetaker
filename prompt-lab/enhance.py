#!/usr/bin/env python3
"""Enhance: transcript + your rough notes + a template  →  notes (your lines vs AI lines, with citations).

Examples
  python enhance.py --transcript samples/demo_meeting.txt --notes samples/demo_notes_sparse.md \
      --title "Q3 launch planning" --date 2026-12-15
  python enhance.py --audio ~/Desktop/meeting.m4a --notes my_notes.md     # transcribes via Deepgram first
  python enhance.py --transcript t.txt --dry-run                           # show the request, no API call
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
from pathlib import Path

import postprocess
import prompting
import templates as tpl_mod
import transcript as tr

HERE = Path(__file__).parent


def enhance(segments, notes: str, template: dict, *, title=None, date=None, attendees=None,
            profile=None, model=None, effort="medium", fallback=True, echo=True, system_path=None,
            vocabulary=None):
    """Run Enhance end to end. Returns (Result, message)."""
    import claude_client  # imported lazily so --dry-run and tests work without the SDK configured
    request = prompting.build_request(segments, notes, template, title=title, date=date,
                                      attendees=attendees, profile=profile, system_path=system_path,
                                      vocabulary=vocabulary)
    message = claude_client.stream_enhance(request, model=model or claude_client.DEFAULT_MODEL,
                                           effort=effort, fallback=fallback, echo=echo)
    lines = postprocess.lines_from_response(message.content)
    return postprocess.reconcile(lines, notes, transcript=postprocess.transcript_text(segments),
                                meeting_date=date), message


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (text or "meeting").lower()).strip("-")[:40] or "meeting"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--transcript", help="transcript file (.txt or .json, incl. Deepgram JSON)")
    src.add_argument("--audio", help="audio file to transcribe with Deepgram first (needs DEEPGRAM_API_KEY)")
    ap.add_argument("--notes", help="your rough notes (text/markdown file); omit for none")
    ap.add_argument("--template", default="auto", help="template id or 'auto' (see templates/)")
    ap.add_argument("--title")
    ap.add_argument("--date", help="meeting date, e.g. 2026-12-15 (used to resolve 'next Friday')")
    ap.add_argument("--attendees", help="comma-separated names")
    ap.add_argument("--vocab", help="comma-separated names/terms to spell correctly, e.g. 'Priya Shah, OKRs'")
    ap.add_argument("--profile", default=str(HERE / "profile.json"),
                    help="JSON with your name/role/company (default: profile.json if present)")
    ap.add_argument("--model", default=None, help="Claude model id (default claude-opus-5-5)")
    ap.add_argument("--effort", default="medium", choices=["low", "medium", "high", "xhigh", "max"])
    ap.add_argument("--no-fallback", action="store_true", help="disable server-side refusal fallback")
    ap.add_argument("--out", default=str(HERE / "out"))
    ap.add_argument("--dry-run", action="store_true", help="print the request instead of calling Claude")
    ap.add_argument("--system-prompt", help="try another Enhance prompt, e.g. prompts/proposed/enhance_tldr_first.md")
    args = ap.parse_args(argv)

    if args.audio:
        import transcribe
        segments = transcribe.deepgram(args.audio)
    else:
        segments = tr.load(args.transcript)
    if not segments:
        sys.exit("The transcript is empty.")

    notes = Path(args.notes).read_text(encoding="utf-8") if args.notes else ""
    template_id = tpl_mod.auto_select(args.title, tpl_mod.transcript_start(segments)) if args.template == "auto" else args.template
    template = tpl_mod.load(template_id)
    attendees = [a.strip() for a in args.attendees.split(",")] if args.attendees else None
    vocabulary = [v.strip() for v in args.vocab.split(",") if v.strip()] if args.vocab else None
    profile = json.loads(Path(args.profile).read_text()) if args.profile and Path(args.profile).exists() else None

    if args.dry_run:
        req = prompting.build_request(segments, notes, template, title=args.title, date=args.date,
                                      attendees=attendees, profile=profile, system_path=args.system_prompt,
                                      vocabulary=vocabulary)
        print(json.dumps(req, indent=2, ensure_ascii=False))
        return 0

    print(f"Template: {template['name']} · segments: {len(segments)} · notes lines: "
          f"{len(postprocess.user_note_lines(notes))}\n", file=sys.stderr)
    result, message = enhance(segments, notes, template, title=args.title, date=args.date,
                              attendees=attendees, profile=profile, model=args.model,
                              effort=args.effort, fallback=not args.no_fallback, system_path=args.system_prompt,
                              vocabulary=vocabulary)

    import claude_client
    run_dir = Path(args.out) / f"{time.strftime('%Y%m%d-%H%M%S')}-{_slug(args.title)}"
    run_dir.mkdir(parents=True, exist_ok=True)
    (run_dir / "notes.tagged.md").write_text(postprocess.to_markdown(result, segments), encoding="utf-8")
    (run_dir / "notes.md").write_text(postprocess.to_markdown(result, segments, tagged=False), encoding="utf-8")
    (run_dir / "notes.html").write_text(postprocess.to_html(result, segments, title=args.title or "Enhanced notes"),
                                        encoding="utf-8")
    tr.save_json(segments, run_dir / "transcript.json")
    (run_dir / "run.json").write_text(json.dumps({
        "template": template_id, "effort": args.effort, "system_prompt": args.system_prompt or "prompts/enhance_system.md",
        "stats": result.stats,
        "usage": claude_client.usage_summary(message)}, indent=2), encoding="utf-8")

    s = result.stats
    print(f"\n✅ Saved to {run_dir}\n   Open notes.html in your browser.\n"
          f"   Your lines kept: {s['user_lines_preserved']}/{s['user_lines']} (restored {s['user_lines_restored']}) · "
          f"AI lines: {s['ai_lines']} (uncited: {s['ai_uncited']})", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
