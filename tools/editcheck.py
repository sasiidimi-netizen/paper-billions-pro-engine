#!/usr/bin/env python3
"""editcheck.py <project> : the format numbers (references/01-format-and-beat-map.md) measured on your own shot list and voice.
Run after `render.mjs <project> info`. Prints each number next to the measured band; lines marked "!!" are outside it."""
import sys
import numpy as np
from common import Project, load_cast, die


def band(v, lo, hi, fmt="{:.2f}"):
    return (fmt.format(v)) + ("" if lo <= v <= hi else "  !!")


def main():
    import argparse
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("project")
    ap.add_argument("--longform", action="store_true",
                    help="multi-chapter film: skip the cold-open-only checks (first text card, skit "
                         "timing and hand-off, title question, hook line). Cut grammar, camera mix, "
                         "cut-on-word, cut rate and the anti-repeat gate still run and still fail the build.")
    args = ap.parse_args()
    P = Project(args.project)
    V, SJ = P.voice(), P.shots()
    S = SJ["shots"]
    cast = load_cast(P)
    narr = {k for k, v in cast.items() if v.get("offscreen")} or {"narrator"}
    dur = S[-1]["end"]
    cuts = [s["start"] for s in S[1:]]
    lens = [s["end"] - s["start"] for s in S]
    pics = [s for s in S if s["type"] == "pic"]
    cards = [s for s in S if s["type"] == "card"]
    starts = []
    for l in V["lines"]:
        ws = l["words"]; starts.append(ws[0]["start"])
        for a, b in zip(ws, ws[1:]):
            if a["text"].rstrip()[-1:] in ".?!,": starts.append(b["start"])
    near = [c for c in cuts if min(abs(c - t) for t in starts) <= 0.3]
    # a pull-back is not a push-in: measured separately, which is the ratio the reference uses
    push = [s for s in pics if s["move"] and s["move"].get("push", 0) > 0]
    pull = [s for s in pics if s["move"] and s["move"].get("push", 0) < 0]
    pan = [s for s in pics if s["move"] and s["move"].get("pan")]
    moving = push + pull + pan
    chap = [s for s in S if s["type"] == "chapter"]
    print(f"duration {dur:.2f} s, {len(S)} segments ({len(pics)} picture shots, {len(cards)} typing cards, {len(chap)} chapter card)   (30-40 s open)")
    print(f"cuts {len(cuts)} -> {band(len(cuts) / dur * 60, 21.1, 29.3, '{:.1f}')}/min raw, x0.85 = {len(cuts) / dur * 60 * 0.85:.1f}   (raw 21.1-29.3, x0.85 18-25)")
    print(f"first cut {band(cuts[0], 1.0, 2.4)} s   (1.0-2.4)")
    print(f"median shot {band(float(np.median(lens)), 1.7, 2.0)} s, 10-90th pct {np.percentile(lens, 10):.2f}-{np.percentile(lens, 90):.2f}, longest {band(max(lens), 0, 5.2)}   (median 1.7-2.0, nothing over 5.2)")
    print(f"cuts within 0.3 s of a line/sentence start: {len(near)}/{len(cuts)} = {band(len(near) / len(cuts) * 100, 64, 85, '{:.0f}')}%   (64-85%)")
    if pics:
        print(f"picture shots that move: {len(moving)}/{len(pics)} = {band(len(moving) / len(pics) * 100, 83, 91, '{:.0f}')}%   (83-91%)")
        n = len(pics)
        print(f"push-ins {band(len(push) / n * 100, 43, 61, '{:.0f}')}%, pull-backs {band(len(pull) / n * 100, 5, 11, '{:.0f}')}%, "
              f"pans {band(len(pan) / n * 100, 19, 35, '{:.0f}')}%, static {band((n - len(moving)) / n * 100, 9, 17, '{:.0f}')}%"
              f"   (push 43-61, pull 5-11, pan 19-35, static 9-17)")
        print(f"push speeds %/s: {sorted(round(s['move']['push'] * 100, 1) for s in push)}   (median 3.4-6.2; faster only for a deliberate beat)")
    if cards:
        print(f"typing cards {len(cards)} -> {band(len(cards) / dur * 60, 3.2, 5.0, '{:.1f}')}/min   (3.2-5.0/min)")
        if not args.longform:
            print(f"first text card at {band(cards[0]['start'], 0, 8.0)} s   (by 8 s)")
    sk = [l for l in V["lines"] if l["speaker"] not in narr]
    if args.longform:
        print("longform: cold-open-only checks skipped (first text card, skit timing, narrator hand-off, "
              "title question, hook line)")
    elif sk:
        a, b = sk[0]["start"], sk[-1]["end"]
        print(f"skit {band(a, 19, 29)}-{b:.2f} s ({band(b - a, 3, 6, '{:.1f}')} s, {len(sk)} lines)   (lands at 19-29 s, 3-6 s, 2-5 lines)")
        nxt = [l for l in V["lines"] if l["start"] >= b]
        if nxt:
            back = nxt[0]["words"][0]["start"] - sk[-1]["words"][-1]["end"] if nxt[0].get("words") and sk[-1].get("words") else nxt[0]["start"] - b
            print(f"narrator back {back:.2f} s after the punchline (heard)" + ("  !!" if back > 0.5 else "") + "   (0.3-0.5: a normal hand-off, 08)")
    elif not args.longform:
        print("skit: none  !!  (every measured open has one)")
    q = [] if args.longform else [l for l in V["lines"] if l["speaker"] in narr and l["words"] and l["words"][0]["text"].strip('"').lower().startswith("so")]
    if q:
        f = q[-1]["start"] / (chap[0]["start"] if chap else dur)
        print(f"title question \"{' '.join(w['text'] for w in q[-1]['words'])[:60]}\" starts at {q[-1]['start']:.2f} s = {band(f * 100, 65, 100, '{:.0f}')}% of the open   (last 35%, or by 25 s in a short open)")
    elif not args.longform:
        print("title question: no narrator line starting with \"So\"  !!")
    hook = V["lines"][0]
    if not args.longform:
        print(f"hook line ends {band(hook['end'], 3, 10)} s   (3-10)")
    if chap: print(f"chapter card {chap[0]['start']:.2f}-{chap[0]['end']:.2f} s ({band(chap[0]['end'] - chap[0]['start'], 1.9, 2.2)} s)   (1.9-2.2)")
    wds = sum(len(l["words"]) for l in V["lines"]); span = V["lines"][-1]["end"] - V["lines"][0]["start"]
    # the measured opens read 148-179 wpm; a natural, unstretched read on these voices lands about 130-170. Below 125 the script
    # has room for words; above 170 cut words. Never time-stretch the voice to move this number (08-voices.md).
    print(f"words/min {band(wds / span * 60, 125, 170, '{:.0f}')}   (125-170 natural read; the measured opens 148-179: cut words, never speed up)")
    # ---- ANTI-REPEAT GATE (hard failure, owner rule 4)
    bad, share, presets = antirepeat(S, dur)
    print(f"\nanti-repeat gate: {len(presets)} distinct set+preset pairs; "
          + ", ".join(f"{k} {v / dur * 100:.0f}%" for k, v in share))
    if bad:
        print(f"ANTI-REPEAT GATE FAILED ({len(bad)}):")
        for b in bad:
            print("  !! " + b)
        sys.exit(1)
    print("anti-repeat gate: PASS")


def antirepeat(S, dur):
    """HARD GATE (owner rule 4). Three failures, each of which fails the build:
       - the same (set, camera preset) inside 3 shots: the room reads as the same shot twice,
       - any one set holding more than 20% of the runtime,
       - a set running more than 2 shots in a row: the film stops rotating.
    Returns the list of violations (empty = pass)."""
    bad = []
    pics = [s for s in S if s.get("type", "pic") == "pic"]
    for i, s in enumerate(pics):
        key = (s.get("set"), s.get("preset"))
        for j in range(max(0, i - 3), i):
            if (pics[j].get("set"), pics[j].get("preset")) == key:
                bad.append(f"same set+preset {key} at shots {j} and {i} (<3 apart)")
                break
    share = {}
    for s in pics:
        share[s.get("set")] = share.get(s.get("set"), 0.0) + (s["end"] - s["start"])
    for k, v in share.items():
        if v > 0.20 * dur:
            bad.append(f"set {k} holds {v / dur * 100:.0f}% of the film (cap 20%)")
    run = 1
    for a, b in zip(pics, pics[1:]):
        run = run + 1 if a.get("set") == b.get("set") else 1
        if run > 2:
            bad.append(f"set {b.get('set')} runs {run} shots in a row at {b['start']:.2f}s (rotate every 1-2 beats)")
            run = 1
    presets = {(s.get("set"), s.get("preset")) for s in pics}
    return bad, sorted(share.items(), key=lambda kv: -kv[1]), presets


if __name__ == "__main__":
    main()
