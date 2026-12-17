#!/usr/bin/env python3
"""inkcheck.py - measure the ink line on a silhouette edge and on an interior crease, and compare them.

The reference draws two weights of line: a heavy dark line where a form meets the background (the silhouette) and a
lighter, thinner line where two faces of the same form meet (the crease). This measures both on one frame and fails when
the interior is as heavy as the silhouette, which is what the engine draws today.

  python3 tools/inkcheck.py --still /tmp/inkprobe.png --sil 640,330 --crease 640,470 --window 40

Each probe is "x,y,axis": axis h scans the row y from x-window to x+window (a line crossing a vertical edge),
axis v scans the column x from y-window to y+window (a line crossing a horizontal edge). The darkest contiguous run
of ink on that scan is measured: its width in pixels, its darkest luma, and its ink integral (how much light it removes
against the local background). The rule is the ratio of the crease to the silhouette.
"""
import argparse, json, struct, sys, zlib

INK_MAX = 0.16          # a pixel darker than this on the scan is ink
MAX_RATIO_WIDTH = 0.80  # an interior line may not be wider than 80% of a silhouette line
MAX_RATIO_INK = 0.85    # nor remove more than 85% of the light


def load(fn):
    d = open(fn, 'rb').read(); i = 8; idat = b''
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


def luma(px):  # bt709
    return (0.2126*px[0] + 0.7152*px[1] + 0.0722*px[2]) / 255.0


def scan(rows, bpp, w, h, probe, window):
    x0, y0, axis = probe
    vals = []
    for d in range(-window, window+1):
        x = x0 + (d if axis == 'h' else 0); y = y0 + (d if axis == 'v' else 0)
        if not (0 <= x < w and 0 <= y < h): continue
        o = x*bpp; row = rows[y]
        vals.append((d, luma(row[o:o+3])))
    if not vals: sys.exit('inkcheck: probe outside the frame')
    bg = sorted(v for _, v in vals)[len(vals)//2]           # the local background is the median of the scan
    runs, cur = [], []
    for d, v in vals:
        if v < INK_MAX: cur.append((d, v))
        elif cur: runs.append(cur); cur = []
    if cur: runs.append(cur)
    if not runs: sys.exit('inkcheck: no ink found on that scan')
    run = min(runs, key=lambda r: min(v for _, v in r))
    width = len(run)
    darkest = min(v for _, v in run)
    ink = sum(max(0.0, bg - v) for _, v in run)
    return {'probe': probe, 'width_px': width, 'darkest': round(darkest, 4),
            'ink': round(ink, 2), 'background': round(bg, 4)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--still', required=True)
    ap.add_argument('--sil', required=True, help='x,y,axis for the silhouette edge')
    ap.add_argument('--crease', required=True, help='x,y,axis for the interior crease')
    ap.add_argument('--window', type=int, default=40)
    ap.add_argument('--json', action='store_true')
    a = ap.parse_args()
    rows, bpp, w, h = load(a.still)
    def parse(s):
        p = s.split(','); return (int(p[0]), int(p[1]), p[2].strip())
    sil = scan(rows, bpp, w, h, parse(a.sil), a.window)
    cre = scan(rows, bpp, w, h, parse(a.crease), a.window)
    rw = cre['width_px'] / max(1, sil['width_px'])
    ri = cre['ink'] / max(1e-6, sil['ink'])
    ok = rw <= MAX_RATIO_WIDTH and ri <= MAX_RATIO_INK
    out = {'silhouette': sil, 'crease': cre, 'ratio_width': round(rw, 3), 'ratio_ink': round(ri, 3),
           'limits': {'width': MAX_RATIO_WIDTH, 'ink': MAX_RATIO_INK}, 'pass': ok}
    if a.json:
        print(json.dumps(out, indent=1))
    else:
        print(f"ink  {a.still}")
        print(f"  silhouette  {sil['probe']}  width {sil['width_px']:2d} px  darkest {sil['darkest']:.3f}  ink {sil['ink']:.2f}")
        print(f"  crease      {cre['probe']}  width {cre['width_px']:2d} px  darkest {cre['darkest']:.3f}  ink {cre['ink']:.2f}")
        print(f"  ratio crease/silhouette: width {rw:.2f} (limit {MAX_RATIO_WIDTH})  ink {ri:.2f} (limit {MAX_RATIO_INK})")
        print(('PASS' if ok else 'FAIL') + ' interior line is lighter than the silhouette')
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    main()
