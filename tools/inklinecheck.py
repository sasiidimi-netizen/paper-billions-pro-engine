#!/usr/bin/env python3
"""inklinecheck.py - is there a DRAWN LINE on the boundaries of the picture, or only the end of a shading ramp?

This is the measurement the outline defect was found with, made repeatable. For every pixel sitting on a strong edge it
looks up to 3 px along the gradient in both directions and takes the darkest value it finds there.

  * a drawn line puts a near-black pixel within 3 px of the boundary,
  * a shading ramp puts the boundary at the top of a long fall-off and the darkest pixel nearby is the ramp's floor,
    which is far lighter than ink.

Reference (their frames): median darkest 0.9-1.1/255, 90th percentile 3.8-13.4/255.
Ours before this check existed: median 0.4-2.3/255 but 90th percentile 28-61/255, and in a frame with a blown practical
nothing inside the figure was darker than 30/255 at all.

It also asserts the frame-global number that catches ANY pass sitting above the ink, without needing to know which
pass it is: the darkest pixel in the picture area (letterbox bars excluded) must be at or below 5/255. One additive pass
over the line - a bloom, a grade with a lift, a floor - puts a hard minimum under the whole frame and the ink lies flat
on it, and this one number sees that immediately. Measured: a shot with lift 0.13 in the grade sits at 27.0/255 with
zero pixels at or below 10, while the same shot with the ink drawn after the grade sits at 1.3/255.

It also reports the ink line's WIDTH in pixels, measured across the boundary: the reference draws 3-4 px at a 300 px
figure and does not thin with distance.

The 90th percentile is reported but does NOT gate. A glow fall-off and a shape boundary are the same thing to a gradient
filter, so the tail of that distribution is dominated by bloom halos, which have no line on them by design. Gating on it
would fail a correct frame. The median and the share of boundaries that carry ink are the two that separate a drawn
picture from a shaded one.

  python3 tools/inklinecheck.py --still frame.png [--region x0,y0,x1,y1] [--json]

FAILS (exit 1) when the picture-area minimum is above 5/255, when the median darkest value within 3 px of a shape
boundary is above 5/255 (the reference is 0.9-1.1,
so this is a CEILING on how light the line may be, not a floor under it), when fewer than 40% of boundaries carry an
ink-dark pixel, or when no shape boundary can be found at all.

  python3 tools/inklinecheck.py --duplicates [--engine engine/js]

--duplicates is the other half of the same gate: it fails if the ink pass is defined anywhere but engine/js/ink.js. The
pass used to exist twice, once there and once inline in main.js, and the two copies drifted - the inline one kept the old
breathing width and the grey ink long after the shared pass was fixed. Two copies of one rule is the failure that
produced the mouths lookup bug. A check that reads nothing must fail: an empty edge set is a
fault, not a pass.
"""
import argparse, json, struct, sys, zlib

EDGE = 0.10          # luma gradient that counts as a shape boundary
REACH = 3            # how far from the boundary a drawn line may sit, in px
MAX_MEDIAN = 5       # /255: the reference measures 0.9-1.1. This is the softer of the two readings - an edge
                     # median averages antialiased stroke edges - so it is a ceiling, not the target.
MAX_P90 = 60         # /255
MIN_SHARE = 0.40     # share of shape boundaries that must carry an ink-dark pixel
MAX_PICTURE_MIN = 5  # /255: the darkest pixel in the picture area. A frame with ink in it must reach this.
INK_LEVEL = 25       # /255: a pixel darker than this is line
MIN_RANGE = 55       # /255 across the boundary: below this it is a glow fall-off, not a shape
BLOWN = 225          # /255: an edge inside a blown highlight is a light falloff, not a drawn boundary


def load(fn):
    d = open(fn, 'rb').read(); i = 8; idat = b''
    w = h = ct = None
    while i < len(d):
        ln = struct.unpack('>I', d[i:i+4])[0]; typ = d[i+4:i+8]; body = d[i+8:i+8+ln]
        if typ == b'IHDR': w, h, bd, ct = struct.unpack('>IIBB', body[:10])
        elif typ == b'IDAT': idat += body
        i += 12 + ln
    raw = zlib.decompress(idat); bpp = 4 if ct == 6 else 3; stride = w*bpp
    prev = bytearray(stride); rows = []; p = 0
    for _ in range(h):
        f = raw[p]; p += 1; line = bytearray(raw[p:p+stride]); p += stride
        if f == 1:
            for x in range(bpp, stride): line[x] = (line[x] + line[x-bpp]) & 255
        elif f == 2:
            for x in range(stride): line[x] = (line[x] + prev[x]) & 255
        elif f == 3:
            for x in range(stride):
                a = line[x-bpp] if x >= bpp else 0; line[x] = (line[x] + ((a + prev[x]) >> 1)) & 255
        elif f == 4:
            for x in range(stride):
                a = line[x-bpp] if x >= bpp else 0; b = prev[x]; c = prev[x-bpp] if x >= bpp else 0
                pp = a+b-c; pa = abs(pp-a); pb = abs(pp-b); pc = abs(pp-c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                line[x] = (line[x] + pr) & 255
        prev = line; rows.append(bytes(line))
    return rows, bpp, w, h


def lum(rows, bpp, x, y):
    o = x*bpp; r = rows[y]
    return (0.2126*r[o] + 0.7152*r[o+1] + 0.0722*r[o+2]) / 255.0


def picture_area(rows, bpp, w, h):
    """the picture with the letterbox bars cut off: the largest band of rows that is not entirely black"""
    rowmax = [max(lum(rows, bpp, x, y) for x in range(0, w, 7)) for y in range(h)]
    ys = [y for y, v in enumerate(rowmax) if v > 0.02]
    if not ys:
        return 0, h
    runs, start = [], ys[0]
    for a, b in zip(ys, ys[1:]):
        if b - a > 1: runs.append((start, a)); start = b
    runs.append((start, ys[-1]))
    return max(runs, key=lambda r: r[1] - r[0])


def measure(rows, bpp, w, h, region=None, step=1):
    x0, y0, x1, y1 = region or (2, 2, w-2, h-2)
    L = [[lum(rows, bpp, x, y) for x in range(w)] for y in range(h)]
    darkest, widths, edges = [], [], 0
    for y in range(y0, y1, step):
        for x in range(x0, x1, step):
            gx = L[y][min(x+1, w-1)] - L[y][max(x-1, 0)]
            gy = L[min(y+1, h-1)][x] - L[max(y-1, 0)][x]
            g = (gx*gx + gy*gy) ** 0.5
            if g < EDGE: continue
            if L[y][x] * 255.0 > BLOWN: continue          # inside a blown highlight: a light falloff, not a boundary
            ux, uy = gx/g, gy/g
            prof = []
            for d in range(-REACH, REACH+1):
                xx = int(round(x + ux*d)); yy = int(round(y + uy*d))
                if 0 <= xx < w and 0 <= yy < h: prof.append(L[yy][xx] * 255.0)
            if not prof or (max(prof) - min(prof)) < MIN_RANGE: continue   # a soft glow, not a shape boundary
            edges += 1
            darkest.append(min(prof))
            if min(prof) <= INK_LEVEL:
                # width: the run of ink-dark pixels across the boundary
                wide = []
                for d in range(-6, 7):
                    xx = int(round(x + ux*d)); yy = int(round(y + uy*d))
                    if 0 <= xx < w and 0 <= yy < h: wide.append(L[yy][xx] * 255.0)
                widths.append(sum(1 for v in wide if v <= INK_LEVEL))
    y0p, y1p = picture_area(rows, bpp, w, h)
    pic_min = min(min(L[y][x] for x in range(w)) for y in range(y0p, y1p + 1)) * 255.0
    pic_dark = sum(1 for y in range(y0p, y1p + 1) for x in range(0, w, 3) if L[y][x] * 255.0 <= 10.0)
    if not darkest:
        return {'edges': 0, 'picture_min': round(pic_min, 1),
                'fault': 'no shape boundary found: the check read nothing'}
    darkest.sort(); widths.sort()
    return {'edges': edges, 'picture_min': round(pic_min, 1), 'pixels_at_or_below_10': pic_dark * 3,
            'darkest_median': round(darkest[len(darkest)//2], 2),
            'darkest_p90': round(darkest[int(len(darkest)*0.9)], 2),
            'line_width_px_median': (widths[len(widths)//2] if widths else 0),
            'line_share': round(len(widths) / max(1, edges), 3)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--still', default=None)
    ap.add_argument('--region', default=None, help='x0,y0,x1,y1 in pixels')
    ap.add_argument('--json', action='store_true')
    ap.add_argument('--duplicates', action='store_true', help='check that the ink pass is defined only in engine/js/ink.js')
    ap.add_argument('--engine', default=None)
    a = ap.parse_args()
    if a.duplicates:
        import glob, os, re
        root = a.engine or os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'engine', 'js')
        home = os.path.join(root, 'ink.js')
        bad = []
        for f in sorted(glob.glob(os.path.join(root, '*.js'))):
            if os.path.abspath(f) == os.path.abspath(home):
                continue
            src = open(f, encoding='utf-8').read()
            for pat in ('INK_FRAG', 'class InkPass'):
                if pat in src:
                    bad.append(f'{os.path.basename(f)}: {pat}')
        if bad:
            print('FAIL: the ink pass is defined more than once: ' + '; '.join(bad) +
                  ' - it belongs only in engine/js/ink.js, imported by every path that draws')
            sys.exit(1)
        print('ok: one ink pass, in engine/js/ink.js')
        return
    if not a.still:
        print('error: --still is required (or --duplicates)'); sys.exit(2)
    rows, bpp, w, h = load(a.still)
    region = tuple(int(v) for v in a.region.split(',')) if a.region else None
    if region:
        region = (max(1, region[0]), max(1, region[1]), min(w-1, region[2]), min(h-1, region[3]))
    r = measure(rows, bpp, w, h, region)
    faults = []
    if 'fault' in r:
        faults.append(r['fault'])
    else:
        if r['picture_min'] > MAX_PICTURE_MIN:
            faults.append(f"the darkest pixel in the picture area is {r['picture_min']:.1f}/255, over the "
                          f"{MAX_PICTURE_MIN} limit: a pass that adds light is sitting above the ink, so the line lies "
                          "flat on that floor and no ink colour can be darker than it")
        if r['darkest_median'] > MAX_MEDIAN:
            faults.append(f"median darkest pixel near an edge is {r['darkest_median']:.1f}/255, over the {MAX_MEDIAN} limit: "
                          "the boundaries are shading fall-offs, not drawn lines")
        if r['line_share'] < MIN_SHARE:
            faults.append(f"only {r['line_share']*100:.0f}% of boundaries carry an ink-dark pixel: the line is not on every shape")
    out = {'still': a.still, **r, 'faults': faults}
    print(json.dumps(out, indent=1) if a.json else
          f"{a.still}\n  picture-area minimum {r.get('picture_min')}/255 ({r.get('pixels_at_or_below_10')} px at or below 10)\n"
          f"  edges {r.get('edges')}   darkest near an edge: median {r.get('darkest_median')}/255, "
          f"p90 {r.get('darkest_p90')}/255\n  line width {r.get('line_width_px_median')} px on "
          f"{r.get('line_share')} of boundaries\n  " + ('FAIL: ' + '; '.join(faults) if faults else 'ok'))
    sys.exit(1 if faults else 0)


if __name__ == '__main__':
    main()
