#!/usr/bin/env python3
"""craftcheck.py <project> : the production craft of a long-form film, measured on its own shot list.

`editcheck.py` owns the 30-40 s cold open. This owns the whole film: the shot-length distribution, the
cut rate, what kind of cut joins what, the movement mix, whether a shot resolves its action before it
is cut away, and the guarantee every shot has to keep.

Bands are the reference's, measured by `tools/craft_measure.py` on Paper Billions (see
docs/references/11-production-craft.md for the numbers and their source). A line marked "!!" is outside
the band. Two of the checks are HARD: they fail the build, because they are the rules that make a shot
read at all rather than a rhythm that can be argued with.
"""
import argparse
import sys

import numpy as np

from common import Project, load_cast, die

# The reference, measured: 550 shots over 1,416.26 s, median 1.94 s, 23.26 cuts a minute, 34.5% under
# 1 s, 41.8% under 1.4 s, 31.6% over 3 s, p90 5.78 s, max 26.94 s. See references/11-production-craft.md
# for the instrument and its limits.
#
# The two shape bands are one-sided on purpose. The instrument that measured the reference under-counts
# short shots and over-counts long ones, so 34.5% is a floor and 31.6% is a ceiling: a film built to this
# skill has to clear the floor and stay under the ceiling, not hit both exactly.
BANDS = {
    "cuts_per_min": (18.0, 28.0),        # reference 23.26
    "median_shot_s": (1.5, 2.5),         # reference 1.94
    "p10_shot_s": (0.2, 0.7),            # reference 0.34, at the instrument's resolution limit
    "p90_shot_s": (4.0, 7.5),            # reference 5.78
    "share_under_1s": (0.25, 1.0),       # reference 34.5% measured, and a floor
    "share_over_3s": (0.20, 0.40),       # reference 31.6% measured, and a ceiling
    "flat_middle_max": (0.0, 0.60),      # share of shots between 1.4 and 3.0 s: the clamp's own shape
    # camera mix, measured on the cold opens in 07-camera-and-cutting.md, not on the whole film
    "push_share": (0.43, 0.61),
    "pan_share": (0.19, 0.35),
    "static_share": (0.09, 0.17),
    "cut_on_word_share": (0.64, 0.85),   # the cold-open rule in 07; the reference's own rate is unmeasured
}


def band(v, lo, hi, fmt="{:.2f}"):
    return fmt.format(v) + ("" if lo <= v <= hi else "  !!")


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("project")
    args = ap.parse_args()

    P = Project(args.project)
    V, SJ = P.voice(), P.shots()
    S = SJ["shots"]
    cast = load_cast(P)
    dur = S[-1].get("end") or SJ.get("end")
    pics = [s for s in S if s.get("type", "pic") == "pic"]
    lens = np.array([s["end"] - s["start"] for s in pics])
    cuts = [s["start"] for s in pics[1:]]

    # ---- cut rate and shot length
    print(f"{len(pics)} picture shots over {dur:.1f} s")
    print(f"cuts/min {band(len(cuts) / dur * 60, *BANDS['cuts_per_min'], fmt='{:.1f}')}"
          f"   (reference {BANDS['cuts_per_min'][0]:.1f}-{BANDS['cuts_per_min'][1]:.1f})")
    print(f"shot length median {band(float(np.median(lens)), *BANDS['median_shot_s'])} s, "
          f"p10 {band(float(np.percentile(lens, 10)), *BANDS['p10_shot_s'])} s, "
          f"p90 {band(float(np.percentile(lens, 90)), *BANDS['p90_shot_s'])} s")
    u1 = float((lens < 1).mean())
    o3 = float((lens >= 3).mean())
    mid = float(((lens >= 1.4) & (lens <= 3.0)).mean())
    print(f"share under 1 s {band(u1, *BANDS['share_under_1s'], fmt='{:.0%}')}, "
          f"over 3 s {band(o3, *BANDS['share_over_3s'], fmt='{:.0%}')}"
          f"   (a distribution, not an average: the rhythm is in the short shots)")
    print(f"the flat middle: {band(mid, *BANDS['flat_middle_max'], fmt='{:.0%}')} of shots sit between "
          f"1.4 and 3.0 s   (over 60% is a film with one shot length and no rhythm)")
    if mid > BANDS["flat_middle_max"][1]:
        print("  !! the clamp is shaping the film: MAX_SHOT_S 3.0 and MIN_KEEP_S 1.4 in "
              "pipeline/4_shot_briefs.py leave only this band to cut in")

    # ---- cut on a word
    starts = []
    for l in V["lines"]:
        ws = l.get("words") or []
        if not ws:
            continue
        starts.append(ws[0]["start"])
        for a, b in zip(ws, ws[1:]):
            if a["text"].rstrip()[-1:] in ".?!,":
                starts.append(b["start"])
    near = [c for c in cuts if starts and min(abs(c - t) for t in starts) <= 0.3]
    share = len(near) / max(1, len(cuts))
    print(f"cuts within 0.3 s of a line or clause start {band(share, *BANDS['cut_on_word_share'], fmt='{:.0%}')}"
          f"   (the cold-open rule in 07: 64-85%; the reference's own rate is not measured)")

    # ---- transitions: the engine has hard cut, whip-in and flash
    whip = [s for s in pics if s.get("whipIn")]
    flash = [s for s in pics if s.get("flashIn")]
    print(f"transitions: hard cut {len(pics) - len(whip) - len(flash)}, whip-in {len(whip)}, "
          f"flash {len(flash)}   (the reference is overwhelmingly hard cut; see the document)")

    # ---- movement mix
    push = [s for s in pics if (s.get("move") or {}).get("push", 0) > 0]
    pull = [s for s in pics if (s.get("move") or {}).get("push", 0) < 0]
    pan = [s for s in pics if (s.get("move") or {}).get("pan")]
    moving = set(id(s) for s in push + pull + pan)
    static = [s for s in pics if id(s) not in moving]
    n = max(1, len(pics))
    print(f"movement: push {band(len(push) / n, *BANDS['push_share'], fmt='{:.0%}')}, "
          f"pull {len(pull) / n:.0%}, pan {band(len(pan) / n, *BANDS['pan_share'], fmt='{:.0%}')}, "
          f"static {band(len(static) / n, *BANDS['static_share'], fmt='{:.0%}')}")

    # ---- staging: does a shot resolve what it starts, or is it cut away from mid-action?
    mid, resolving, late = [], 0, []
    for s in pics:
        acts = (s.get("act") or {})
        keys = [k for v in acts.values() if isinstance(v, list) for k in v if isinstance(k, list)]
        if not keys:
            continue
        last = max(k[0] for k in keys if isinstance(k[0], (int, float)))
        span = s["end"] - s["start"]
        if last > span - 0.2:
            late.append((s["id"], round(last - span, 2)))
        elif last > span - 0.6:
            mid.append(s["id"])
        else:
            resolving += 1
    print(f"staging: {resolving} shots settle their last pose key inside the shot, "
          f"{len(mid)} land it in the last 0.6 s, {len(late)} start it after the cut")
    for sid, over in late:
        print(f"  !! {sid}: the last pose key is {over:.2f} s past the cut, so the action never lands")

    # ---- HARD RULE 1: no empty shot
    empty = []
    for s in pics:
        has_thing = bool(s.get("props2d") or s.get("tag") or s.get("counter") or s.get("title")
                         or s.get("cast") or s.get("fg") or s.get("hide"))
        if not has_thing:
            empty.append(s["id"])
    print(f"\nno empty shot: {len(pics) - len(empty)}/{len(pics)} picture shots declare a subject")
    for sid in empty:
        print(f"  !! {sid}: nothing in the shot says what it is about (no cast, prop, tag or counter)")

    # ---- HARD RULE 2: every shot moves (or is one of the few deliberate holds)
    dead = [s["id"] for s in static if not (s.get("act") or s.get("props2d") or s.get("cue"))]
    if dead:
        print(f"  !! {len(dead)} static shots with nothing moving in them: {', '.join(dead[:6])}"
              f"   (a still frame is the one thing the reference never cuts to)")

    failed = bool(empty or dead or late)
    print("\ncraftcheck: " + ("FAILED" if failed else "PASS"))
    if failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
