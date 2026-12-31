"""Fits the weights in web/js/ask.js from labelled questions. Needs numpy and scipy.

Usage: python ask_fit.py FEATURES.json [--write]      (features made by ask_features.mjs; --write updates web/js/ask-weights.js)

One score per transcript line, plus one for "nobody said"; a softmax over all of them should put its weight on the
lines that answer. Every reported score is for meetings the weights were not fitted on (leave-one-meeting-out).
"""
import json
import sys
from pathlib import Path

import numpy as np
from scipy.optimize import minimize

WORD_FEATURES, WORD_NONE = 26, 8      # same numbers as in ask.js


def load(path, with_model):
    out = []
    for d in json.load(open(path)):
        keep = [i for i, r in enumerate(d["rows"]) if r is not None]
        x = np.array([d["rows"][i] for i in keep], float)
        n = np.array(d["none"], float)
        if not with_model:
            x, n = x[:, :WORD_FEATURES], n[:WORD_NONE]
        gold = np.array([i in d["gold"] for i in keep])
        also = np.array([i in d["also"] for i in keep]) & ~gold
        out.append(dict(d, keep=keep, x=x, n=n, g=gold, a=also))
    return out


def fit(data, l2):
    kx, kn = data[0]["x"].shape[1], len(data[0]["n"])
    # One long table: every line of every question, then that question's "nobody said" row.
    rows, hit, start = [], [], []
    for d in data:
        use = ~d["a"]
        start.append(sum(map(len, rows)))
        rows += [np.hstack([d["x"][use], np.zeros((use.sum(), kn))]), np.hstack([np.zeros(kx), d["n"]])[None]]
        hit += [*d["g"][use], d["type"] == "absent"]
    x, hit, start = np.vstack(rows), np.array(hit, float), np.array(start)
    size = np.diff(np.append(start, len(x)))
    scale = np.sqrt((x**2).mean(0)) + 1e-3
    x = x / scale
    reg = np.full(kx + kn, l2)
    reg[kx] = l2 / 100

    def loss(w):
        s = x @ w
        p = np.exp(s - np.repeat(np.maximum.reduceat(s, start), size))
        z, zt = np.add.reduceat(p, start), np.add.reduceat(p * hit, start) + 1e-12
        grad = (p / np.repeat(z, size) - p * hit / np.repeat(zt, size)) @ x
        return -np.log(zt / z).mean() + (reg * w * w).sum(), grad / len(data) + 2 * reg * w

    w = minimize(loss, np.zeros(kx + kn), jac=True, method="L-BFGS-B", options=dict(maxiter=300)).x / scale
    return w[:kx], w[kx:]


def grade(d, w, bias, also):
    s, none = d["x"] @ w[0], d["n"] @ w[1] + bias
    o = np.argsort(-s)
    if s[o[0]] < none:
        return "right" if d["type"] == "absent" else "missed"
    if d["type"] == "absent":
        return "misleading"
    picked = [k for k in o[:2] if s[k] > s[o[0]] - also and s[k] > none]
    if not any(d["g"][k] for k in picked):
        return "misleading"
    return "partly" if sum(not d["g"][k] and not d["a"][k] for k in picked) > len(picked) / 2 else "right"


def main():
    out = {}
    for with_model in (False, True):
        data = load(sys.argv[1], with_model)
        meetings = sorted({d["meeting"] for d in data})
        best = None
        for l2 in (0.003, 0.01, 0.03, 0.1):
            ws = {m: fit([d for d in data if d["meeting"] != m], l2) for m in meetings}
            for bias in (-1, -0.5, 0, 0.5, 1, 1.5, 2):
                for also in (0.4, 0.8, 1.2):
                    g = [grade(d, ws[d["meeting"]], bias, also) for d in data]
                    # A wrong answer is worse than an honest "I couldn't find that".
                    u = sum(dict(right=1, partly=0.4, missed=0, misleading=-0.7)[x] for x in g) / len(g)
                    if best is None or u > best[0]:
                        best = (u, l2, bias, also, g)
        u, l2, bias, also, g = best
        print("\nwith the ranking model" if with_model else "\nwords only", f"l2={l2} bias={bias} also={also}")
        for name in ["all", *sorted({d["group"] for d in data}), "answered", "undecided", "absent"]:
            k = [x for x, d in zip(g, data) if name in ("all", d["group"], d["type"])]
            print(f"  {name:10} {len(k):4}", *(f"{r} {100 * k.count(r) / len(k):3.0f}%" for r in ("right", "partly", "missed", "misleading")))
        w = fit(data, l2)
        out["model" if with_model else "words"] = dict(line=[round(v, 3) for v in w[0]], none=[round(v, 3) for v in w[1]], bias=bias, also=also)
    if "--write" in sys.argv:
        text = "// Made by prompt-lab/eval/ask_fit.py. Don't edit by hand.\nexport const WEIGHTS = " + json.dumps(out).replace('"words"', '\n  words').replace('"model"', '\n  model') + ";\n"
        (Path(__file__).resolve().parents[2] / "web/js/ask-weights.js").write_text(text)


main()
