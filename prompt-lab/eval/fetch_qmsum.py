#!/usr/bin/env python3
"""Download a few real meetings from the public QMSum dataset (Yale-LILY/QMSum) and turn them into
eval cases in eval/cases_external/ (git-ignored).

QMSum meetings (AMI product-design meetings, ICSI research meetings, parliament committees) come
with human-written summaries, which we use as reference key facts. They have no typed user notes,
so each case gets an empty notes_none.md — write your own notes_sparse.md for the ones you use.

  python eval/fetch_qmsum.py --n 5
"""
from __future__ import annotations

import argparse
import json
import urllib.request
from pathlib import Path

API = "https://api.github.com/repos/Yale-LILY/QMSum/contents/data/ALL/test"
OUT = Path(__file__).resolve().parent / "cases_external"


def get_json(url: str):
    req = urllib.request.Request(url, headers={"User-Agent": "prompt-lab-eval", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read())


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=5)
    args = ap.parse_args(argv)
    listing = [f for f in get_json(API) if f.get("name", "").endswith(".json")][: args.n]
    OUT.mkdir(exist_ok=True)
    for f in listing:
        data = get_json(f["download_url"])
        name = "qmsum_" + Path(f["name"]).stem.lower()
        d = OUT / name
        d.mkdir(exist_ok=True)
        turns = data.get("meeting_transcripts", [])
        lines = [f"{t.get('speaker', 'Speaker')}: {' '.join(str(t.get('content', '')).split())}" for t in turns
                 if str(t.get("content", "")).strip()]
        (d / "transcript.txt").write_text("\n".join(lines) + "\n")
        summary = next((q.get("answer", "") for q in data.get("general_query_list", [])), "")
        facts = [s.strip() for s in summary.replace("\n", " ").split(". ") if len(s.strip()) > 20][:10]
        (d / "case.json").write_text(json.dumps({
            "title": f"QMSum meeting {Path(f['name']).stem}",
            "date": None, "attendees": None, "template": "general",
            "key_facts": facts, "must_not": [],
            "source": "QMSum (Yale-LILY/QMSum), test split — see dataset license",
        }, indent=2))
        (d / "notes_none.md").write_text("")
        print(f"✅ {name}: {len(lines)} turns, {len(facts)} reference facts")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
