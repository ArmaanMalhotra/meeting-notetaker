#!/usr/bin/env python3
"""Transcribe an audio file with Deepgram Nova-3 (speaker labels on) and save our transcript JSON.

Needs DEEPGRAM_API_KEY in the environment (free $200 credit at deepgram.com).
Your audio is sent to Deepgram — only use recordings everyone agreed to.

  python transcribe.py ~/Desktop/meeting.m4a            # writes ~/Desktop/meeting.transcript.json
"""
from __future__ import annotations

import json
import mimetypes
import os
import sys
import urllib.parse
import urllib.request
from pathlib import Path

import transcript as tr

DEEPGRAM_URL = "https://api.deepgram.com/v1/listen"
PARAMS = {"model": "nova-3", "diarize": "true", "utterances": "true", "smart_format": "true",
          "punctuate": "true", "detect_language": "true"}


def deepgram(audio_path: str) -> list[tr.Segment]:
    key = os.environ.get("DEEPGRAM_API_KEY")
    if not key:
        sys.exit("Set DEEPGRAM_API_KEY first (see prompt-lab/README.md).")
    path = Path(audio_path).expanduser()
    mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    req = urllib.request.Request(
        f"{DEEPGRAM_URL}?{urllib.parse.urlencode(PARAMS)}",
        data=path.read_bytes(),
        headers={"Authorization": f"Token {key}", "Content-Type": mime},
        method="POST",
    )
    print(f"Uploading {path.name} to Deepgram…", file=sys.stderr)
    with urllib.request.urlopen(req, timeout=600) as resp:
        data = json.loads(resp.read())
    return tr.from_deepgram(data)


def main(argv=None) -> int:
    argv = argv if argv is not None else sys.argv[1:]
    if not argv:
        print(__doc__)
        return 1
    audio = Path(argv[0]).expanduser()
    segs = deepgram(str(audio))
    out = audio.with_suffix(".transcript.json")
    tr.save_json(segs, out)
    speakers = sorted({s.speaker for s in segs if s.speaker})
    print(f"✅ {len(segs)} segments, speakers: {', '.join(speakers) or 'none'} → {out}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
