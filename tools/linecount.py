#!/usr/bin/env python3
"""linecount.py : count ink lines by walking scanlines, not by counting dark pixels.

A region full of dark surface is not a line, so counting pixels below a threshold measures how much of the frame is
dark - which went UP when flat elevation made a desk front one large flat field, and would have looked like a
regression. A line is a run of dark pixels with a BRIGHTER value on both sides of it, and that is what this counts.

  tools/linecount.py FRAME.png                    # interior lines: dark run bounded by bright on both sides
  tools/linecount.py FRAME.png --silhouette       # silhouette edges: dark run with bright on one side only
  tools/linecount.py FRAME.png --box 300,300,1000,650   # restrict to a region
  tools/linecount.py FRAME.png --json

Every run is reported with its width in pixels, so the same instrument answers "how many lines" and "how thick is the
line". Measured in the frame's own pixels: state the frame's native size when quoting a width.
"""
import argparse, json, sys
import numpy as np
from PIL import Image

INK = 8.0 / 255.0          # the ink line is drawn after the grade at 1/255
BRIGHT = 60.0 / 255.0      # a value that is a fill rather than a shadowed surface


def runs_on_row(row, ink=INK, bright=BRIGHT, silhouette=False):
    dark = row <= ink
    out = []
    x, n = 0, len(row)
    while x < n:
        if not dark[x]:
            x += 1
            continue
        j = x
        while j < n and dark[j]:
            j += 1
        left = row[x - 1] if x > 0 else 0.0
        right = row[j] if j < n else 0.0
        if silhouette:
            if left >= bright or right >= bright:
                out.append(j - x)
        elif left >= bright and right >= bright:
            out.append(j - x)
        x = j
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("frame")
    ap.add_argument("--box", default=None, help="x0,y0,x1,y1 in pixels")
    ap.add_argument("--silhouette", action="store_true", help="count edges with bright on one side only")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    img = Image.open(a.frame).convert("RGB")
    arr = np.asarray(img, dtype=float) / 255.0
    L = 0.2126 * arr[..., 0] + 0.7152 * arr[..., 1] + 0.0722 * arr[..., 2]
    H, W = L.shape
    if a.box:
        x0, y0, x1, y1 = [int(v) for v in a.box.split(",")]
        L = L[max(0, y0):min(H, y1), max(0, x0):min(W, x1)]
    # BOTH DIRECTIONS. A scanline run measures a line's thickness only when the line crosses it: a horizontal line read
    # by a row walk is measured along its length. So the walk runs across rows and down columns and both are reported;
    # a line's thickness is the smaller of the two for that feature.
    rows, cols = [], []
    for row in L:
        rows += runs_on_row(row, silhouette=a.silhouette)
    for col in L.T:
        cols += runs_on_row(col, silhouette=a.silhouette)
    widths = rows + cols
    w = np.array(widths)
    res = {"frame": a.frame, "native": [W, H], "mode": "silhouette" if a.silhouette else "interior",
           "runs": int(w.size),
           "rows": {"runs": len(rows), "median_width": float(np.median(rows)) if rows else None},
           "cols": {"runs": len(cols), "median_width": float(np.median(cols)) if cols else None},
           "median_width": float(np.median(w)) if w.size else None,
           "mean_width": round(float(w.mean()), 2) if w.size else None,
           "p90_width": float(np.percentile(w, 90)) if w.size else None}
    if a.json:
        print(json.dumps(res, indent=1))
    else:
        print("%s  native %dx%d  %s" % (a.frame, W, H, res["mode"]))
        if not w.size:
            print("  no runs found: this frame has no %s line under these thresholds" % res["mode"])
        else:
            print("  %d runs, width median %.0f px, mean %.2f, p90 %.0f"
                  % (res["runs"], res["median_width"], res["mean_width"], res["p90_width"]))
            print("  across rows: %d runs, median %.0f px   |   down columns: %d runs, median %.0f px"
                  % (len(rows), np.median(rows) if rows else -1, len(cols), np.median(cols) if cols else -1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
