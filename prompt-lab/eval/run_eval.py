#!/usr/bin/env python3
"""Run Enhance over every eval case × notes variant, then grade it.

  python eval/run_eval.py                         # all cases in eval/cases (+ eval/cases_external)
  python eval/run_eval.py --cases demo_launch_sync --variants notes_sparse.md
  python eval/run_eval.py --skip-judge            # only deterministic checks (cheaper)

A case folder holds: transcript.txt|json, case.json (title, date, attendees, template, key_facts,
must_not, notes{}), and one or more notes_*.md variants (empty file = no notes).
Each Enhance + judge pair costs roughly a few cents per meeting on Opus 5.5.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

LAB = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(LAB))
sys.path.insert(0, str(LAB / "eval"))

import enhance as enh  # noqa: E402
import judge as jdg  # noqa: E402
import postprocess  # noqa: E402
import templates as tpl_mod  # noqa: E402
import transcript as tr  # noqa: E402

CASE_DIRS = [LAB / "eval" / "cases", LAB / "eval" / "cases_external"]


def find_cases(names: list[str] | None) -> list[Path]:
    found = [d for root in CASE_DIRS if root.exists() for d in sorted(root.iterdir()) if (d / "case.json").exists()]
    return [d for d in found if not names or d.name in names]


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--cases", nargs="*")
    ap.add_argument("--variants", nargs="*", help="e.g. notes_sparse.md")
    ap.add_argument("--model", default=None)
    ap.add_argument("--judge-model", default=jdg.JUDGE_MODEL)
    ap.add_argument("--effort", default="medium")
    ap.add_argument("--skip-judge", action="store_true")
    ap.add_argument("--label", default="", help="name for this run, e.g. 'prompt-v2'")
    ap.add_argument("--out", default=str(LAB / "out"), help="folder for results (default prompt-lab/out)")
    ap.add_argument("--system-prompt", help="evaluate another Enhance prompt, e.g. prompts/proposed/enhance_shorter.md")
    args = ap.parse_args(argv)

    cases = find_cases(args.cases)
    if not cases:
        sys.exit("No eval cases found.")
    run_dir = Path(args.out) / f"eval-{time.strftime('%Y%m%d-%H%M%S')}{'-' + args.label if args.label else ''}"
    run_dir.mkdir(parents=True, exist_ok=True)
    rows = []

    for case_dir in cases:
        case = json.loads((case_dir / "case.json").read_text())
        tfile = next((case_dir / n for n in ("transcript.json", "transcript.txt") if (case_dir / n).exists()))
        segments = tr.load(tfile)
        template_id = case.get("template") or tpl_mod.auto_select(case.get("title", ""), tpl_mod.transcript_start(segments))
        template = tpl_mod.load(template_id)
        variants = sorted(case_dir.glob("notes_*.md"))
        if args.variants:
            variants = [v for v in variants if v.name in args.variants]
        for vfile in variants:
            notes = vfile.read_text()
            tag = f"{case_dir.name}/{vfile.stem}"
            print(f"▶ {tag} …", file=sys.stderr)
            result, message = enh.enhance(segments, notes, template, title=case.get("title"),
                                          date=case.get("date"), attendees=case.get("attendees"),
                                          model=args.model, effort=args.effort, echo=False,
                                          system_path=args.system_prompt)
            notes_md = postprocess.to_markdown(result, segments)
            out = run_dir / case_dir.name / vfile.stem
            out.mkdir(parents=True, exist_ok=True)
            (out / "notes.tagged.md").write_text(notes_md)
            (out / "notes.html").write_text(postprocess.to_html(result, segments, title=tag))
            last = (segments[-1].end or segments[-1].start or 0) if segments else 0
            minutes = max(1.0, last / 60) if last else None
            row = {"case": tag, "template": template_id,
                   **jdg.deterministic_checks(result.stats, template, notes_md, case, minutes)}
            if not args.skip_judge:
                verdict = jdg.judge("\n".join(s.block_text() for s in segments), notes,
                                    case.get("key_facts", []), case.get("must_not", []), notes_md,
                                    extra=case.get("notes", {}).get(vfile.name, ""),
                                    meeting_date=case.get("date"), model=args.judge_model)
                (out / "judge.json").write_text(verdict.model_dump_json(indent=2))
                n_facts = len(case.get("key_facts", []))
                row.update({
                    "faithfulness": verdict.faithfulness.score,
                    "completeness": verdict.completeness.score,
                    "facts": f"{len(set(verdict.key_facts_captured))}/{n_facts}",
                    "conciseness": verdict.conciseness.score,
                    "owners_dates": verdict.owners_and_dates.score,
                    "must_not_violations": len(verdict.must_not_violations),
                    "overall": verdict.overall,
                    "verdict": verdict.one_line_verdict,
                })
            rows.append(row)

    (run_dir / "results.json").write_text(json.dumps(rows, indent=2))
    cols = list(rows[0].keys())
    md = ["| " + " | ".join(cols) + " |", "|" + "---|" * len(cols)]
    md += ["| " + " | ".join(str(r.get(c, "")).replace("|", "/") for c in cols) + " |" for r in rows]
    (run_dir / "results.md").write_text("\n".join(md) + "\n")
    print("\n".join(md))
    print(f"\n✅ Results in {run_dir}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
