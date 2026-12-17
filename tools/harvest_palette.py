#!/usr/bin/env python3
"""harvest_palette.py - pull the colour decisions out of the set files and into the style tokens.

The sets are being deleted. Their geometry goes with them, but the colours inside them are style, and there are over a
thousand literals in fifteen files. This walks the set sources, reads the line each literal sits on (and the two lines
above it, where the comment usually says what the thing is), assigns a ROLE, clusters near-identical colours per role,
and writes the result into config/style_tokens.json under scene_palette.

    python3 tools/harvest_palette.py            # write
    python3 tools/harvest_palette.py --dry      # report only
"""
from __future__ import annotations
import argparse, glob, json, os, re, sys
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
TOKENS = os.path.join(ROOT, 'config', 'style_tokens.json')

# role keywords, most specific first: the first match wins
ROLES = [
    ('skirting', ('skirt',)),
    ('window',   ('window', 'glass', 'blind', 'sky', 'view')),
    ('practical', ('lamp', 'glow', 'light', 'bulb', 'neon', 'screen', 'monitor', 'candle')),
    ('floor',    ('floor', 'ground', 'street', 'pavement', 'rug')),
    ('wall',     ('wall', 'partition', 'backdrop', 'panel')),
    ('metal',    ('metal', 'steel', 'iron', 'rack', 'server', 'pipe', 'frame', 'alu')),
    ('fabric',   ('fabric', 'cloth', 'curtain', 'upholst', 'carpet', 'uniform', 'coat')),
    ('wood',     ('wood', 'desk', 'table', 'chair', 'bench', 'shelf', 'crate', 'door', 'drawer', 'cabinet')),
    ('paper',    ('paper', 'card', 'document', 'note', 'file', 'poster', 'sign')),
    ('plant',    ('plant', 'leaf', 'tree', 'foliage')),
    ('skin',     ('skin', 'face', 'hand')),
    ('ink',      ('ink', 'outline', 'stroke')),
]
HEX = re.compile(r'0x([0-9a-fA-F]{6})|#([0-9a-fA-F]{6})')

def role_of(near_ctx: str, context: str, hexv: str) -> str:
    # the nearest words to the literal are the ones that name the thing: a long line can mention six objects, and the
    # colour belongs to the one beside it, not to whichever keyword the file happens to list first
    for c in (near_ctx.lower(), context.lower()):
        best = None
        for name, keys in ROLES:
            for k in keys:
                i = c.find(k)
                if i >= 0 and (best is None or i < best[0]):
                    best = (i, name)
        if best:
            return best[1]
    r, g, b = rgb(hexv)
    if min(r, g, b) >= 232: return 'highlight'
    if max(r, g, b) <= 40: return 'ink'
    return 'other'

def rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))

def near(a, b, tol=14):
    ra, rb = rgb(a), rgb(b)
    return max(abs(x - y) for x, y in zip(ra, rb)) <= tol

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dry', action='store_true')
    ap.add_argument('--per-role', type=int, default=6)
    a = ap.parse_args()

    per_role = defaultdict(Counter)
    files = sorted(glob.glob(os.path.join(ROOT, 'engine/js/sets/*.js')))
    literals = 0
    for f in files:
        lines = open(f, encoding='utf-8').read().splitlines()
        for i, line in enumerate(lines):
            for m in HEX.finditer(line):
                literals += 1
                h = (m.group(1) or m.group(2)).lower()
                lo, hi = max(0, m.start() - 48), min(len(line), m.end() + 48)
                ctx = ' '.join(lines[max(0, i - 2):i + 1])
                per_role[role_of(line[lo:hi], ctx, h)][h] += 1

    # cluster per role: a colour within tol of one already kept is the same colour
    out, summary = {}, []
    for role, counter in sorted(per_role.items(), key=lambda kv: -sum(kv[1].values())):
        kept = []
        for h, n in counter.most_common():
            for k in kept:
                if near(h, k[0]):
                    k[1] += n
                    break
            else:
                kept.append([h, n])
        kept.sort(key=lambda x: -x[1])
        out[role] = [k[0] for k in kept[:a.per_role]]
        summary.append((role, sum(counter.values()), len(counter), len(kept), out[role]))

    total_unique = sum(s[3] for s in summary)
    print('%-10s %8s %8s %8s  palette' % ('role', 'literals', 'raw', 'kept'))
    for role, n, raw, kept, pal in summary:
        print('%-10s %8d %8d %8d  %s' % (role, n, raw, kept, ' '.join(pal[:4])))
    print('\n%d colour literals in %d set files -> %d distinct colours after clustering' % (literals, len(files), total_unique))

    NEEDED = ['wall', 'floor', 'skirting', 'wood', 'metal', 'fabric', 'skin', 'ink', 'practical', 'window']
    missing = [r for r in NEEDED if not out.get(r)]
    print('a room needs: %s' % ', '.join(NEEDED))
    print('missing from the harvest: %s' % (', '.join(missing) if missing else 'nothing'))

    if a.dry:
        return
    tok = json.load(open(TOKENS, encoding='utf-8'))
    tok['scene_palette'] = {r: pal for r, pal in out.items()}
    tok['_scene_palette_meta'] = {
        'source': 'harvested from engine/js/sets/*.js before the set library was deleted',
        'literals_read': literals,
        'distinct_after_clustering': total_unique,
        'missing_roles': missing,
    }
    json.dump(tok, open(TOKENS, 'w', encoding='utf-8'), indent=2)
    print('\nwrote %s' % TOKENS)

if __name__ == '__main__':
    main()
