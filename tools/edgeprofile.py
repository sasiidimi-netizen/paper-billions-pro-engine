#!/usr/bin/env python3
"""edgeprofile.py <frame.png|jpg> [--step 3]

Measures the ink line on a frame the way the reference uses it: at every clean step edge, how much
darker than both sides the boundary gets (the dip), over how many pixels, binned by the contrast
between the two sides.

The question it answers is whether the outline is universal. A frame where every silhouette carries a
drawn line shows a dip at every contrast; a frame where the line is conditional shows dips at some
contrasts and none at others.

Method. On a grid of points, take a 21 px profile across the point in x and in y. Keep it only when the
two ends are flat plateaus (standard deviation under 5) at least 8/255 apart, which is a step edge and
not a ramp or texture. Then: contrast = the difference between the plateau means; dip = the darker
plateau minus the darkest point between them; dip width = pixels inside the dip below the darker
plateau by 2. A drawn line is a dip of 20 or more over 2-4 px; a soft shadow edge is a shallow dip over
5 px or more; a pure step has no dip.

Limits, stated because they decide how far the table can be trusted: it samples every step edge, not
only silhouettes, so internal part boundaries are in the same bins; a 1 px line on a 1 px aliased edge
reads as a ramp and is dropped; and it cannot tell a drawn line from a shadow that is itself 2 px wide.
The silhouette question needs a person to name twenty edges and check them one at a time.
"""
import argparse
import sys

import numpy as np
from PIL import Image

BINS = [(0, 25), (25, 50), (50, 90), (90, 160), (160, 256)]


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("frame")
    ap.add_argument("--step", type=int, default=3)
    ap.add_argument("--top", type=int, default=96, help="first picture row (below the letterbox)")
    ap.add_argument("--bottom", type=int, default=620, help="last picture row")
    args = ap.parse_args()

    im = np.asarray(Image.open(args.frame).convert("RGB")).astype(np.float32)
    lum = im @ np.array([0.299, 0.587, 0.114], np.float32)
    H, W = lum.shape
    recs = []
    for y in range(max(12, args.top), min(H - 12, args.bottom), args.step):
        for x in range(12, W - 12, args.step):
            for axis in (0, 1):
                p = lum[y, x - 10:x + 11] if axis == 0 else lum[y - 10:y + 11, x]
                if len(p) < 21:
                    continue
                if np.abs(np.diff(p[7:14])).max() < 10:
                    continue
                a, b = p[0:6], p[15:21]
                if a.std() > 5 or b.std() > 5:
                    continue
                if abs(b.mean() - a.mean()) < 8:
                    continue
                mid = p[6:15]
                lo = min(a.mean(), b.mean())
                recs.append((abs(b.mean() - a.mean()), lo - mid.min(), int((mid < lo - 2).sum())))
    if not recs:
        sys.exit("no clean step edges found: is this a frame, and are the letterbox rows right?")
    r = np.array(recs)
    print(f"{args.frame}: {len(r)} clean step edges")
    print(f"{'contrast':>12} {'edges':>7} {'median dip':>11} {'dip>15':>7} {'no dip':>7} {'median width':>13}")
    for lo, hi in BINS:
        s = r[(r[:, 0] >= lo) & (r[:, 0] < hi)]
        if len(s) == 0:
            continue
        print(f"{lo:5d}-{hi:<6d} {len(s):7d} {np.median(s[:, 1]):11.0f} "
              f"{100 * (s[:, 1] > 15).mean():6.0f}% {100 * (s[:, 1] < 5).mean():6.0f}% "
              f"{np.median(s[:, 2]):13.0f}")
    print("\nA universal outline reads as a high dip share in every row. A conditional one does not.")


if __name__ == "__main__":
    main()
