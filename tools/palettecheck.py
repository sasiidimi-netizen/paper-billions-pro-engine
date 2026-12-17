#!/usr/bin/env python3
"""palettecheck.py - does the frame hold a warm light against a cool side?

The reference's most reliable device is a warm practical inside a cool room. A per-act palette shift rotates the whole
harvested palette, so an act declared warm rotates the walls warm along with the light and the contrast the look depends
on goes with it. This measures the frame and fails one that has no cool side at all.

  python3 tools/palettecheck.py --still frame.png              # must hold a warm light AND a cool side
  python3 tools/palettecheck.py --still frame.png --allwarm    # an act that declares it has no cool side on purpose

Measured inside the letterbox: the brightest 10% of content pixels are the lit side, the darkest 40% are the shadow side.
The rule is that the lit side is warmer than the shadow side by at least SPREAD in R-B, and that at least COOL_SHARE of
the VISIBLE surfaces (luma >= 0.06) are genuinely cool (R-B <= -12). The cool share is what catches a room whose walls
were rotated warm along with its lamp: such a room still has cool shadow crescents, because every surface shades cool,
but almost nothing that is a surface in its own right is cold. Both numbers are printed, so a frame that passes says why.
"""
import argparse, struct, sys, zlib

SPREAD = 12.0        # mean (R-B) of the lit side must exceed the shadow side by this much
COOL_SHARE = 0.20    # and at least a fifth of the visible surfaces must be genuinely cool: a warm light with
                     # a tenth of cool shadow in it still reads as a warm room with warm shadows
COOL_RB = -12        # "genuinely cool" means R-B at or below this
VIS_LUMA = 0.06*255  # and only on a surface bright enough to be seen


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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--still', required=True)
    ap.add_argument('--bar', type=float, default=0.128, help='letterbox height per side, 0 for none')
    ap.add_argument('--allwarm', action='store_true', help='the act declares it has no cool side on purpose')
    ap.add_argument('--json', action='store_true')
    a = ap.parse_args()
    rows, bpp, w, h = load(a.still)
    y0, y1 = int(h * a.bar), h - int(h * a.bar)
    px = []
    for y in range(y0, y1):
        row = rows[y]
        for x in range(w):
            o = x*bpp; r, g, b = row[o], row[o+1], row[o+2]
            px.append((0.2126*r + 0.7152*g + 0.0722*b, r - b))
    px.sort()
    n = len(px)
    shadow = px[:int(n*0.40)]
    lit = px[int(n*0.90):]
    m = lambda s: sum(v for _, v in s) / max(1, len(s))
    lit_rb, sh_rb = m(lit), m(shadow)
    # a cool pixel only counts if it is a VISIBLE surface: in a dark frame the vignette corners are very slightly
    # cool and a share taken over every pixel lets an all-warm room pass on its own shadows
    vis = [t for t in px if t[0] >= VIS_LUMA]
    cool = (sum(1 for _, rb in vis if rb <= COOL_RB) / len(vis)) if vis else 0.0
    spread = lit_rb - sh_rb
    ok = (a.allwarm or (spread >= SPREAD and cool >= COOL_SHARE))
    out = {'still': a.still, 'lit_rb': round(lit_rb, 1), 'shadow_rb': round(sh_rb, 1), 'spread': round(spread, 1),
           'cool_share': round(cool, 4), 'limits': {'spread': SPREAD, 'cool_share': COOL_SHARE}, 'allwarm': a.allwarm, 'pass': ok}
    if a.json:
        import json; print(json.dumps(out, indent=1))
    else:
        print(f"palette  {a.still}")
        print(f"  lit side R-B {lit_rb:+.1f}   shadow side R-B {sh_rb:+.1f}   spread {spread:+.1f} (needs >= {SPREAD})")
        print(f"  cool share {cool*100:.1f}% of the visible surfaces (needs >= {COOL_SHARE*100:.0f}%)")
        print(('PASS' if ok else 'FAIL') + (' (declared all-warm)' if a.allwarm else ' a warm light against a cool side'))
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    main()
