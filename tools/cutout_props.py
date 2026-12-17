#!/usr/bin/env python3
"""
Cutout props - a real CC0 photograph turned into an engine prop.

    python tools/cutout_props.py assets/props/_src_bank.jpg bank --scale 1.9 --ink 9

Steps, all local and offline after the first rembg model download:
  1. rembg (u2net) strips the background, giving an RGBA object on transparency.
  2. the object is cropped to its alpha bounds.
  3. luminance is posterised into the engine's measured grey palette
     (config/style_tokens.json -> color.measured_dominant_palette) and nudged toward
     the mid grey, so the photo stops looking like a photo next to flat ink.
  4. the same brush-ink outline the sets and cast use is drawn by dilating the alpha
     and filling the ring with the engine ink colour.

The licence sidecar `<src>.json` next to the source photo is copied into the manifest,
so every prop carries its creator, licence and source page. Nothing is fetched here.

Props are opt-in at render time: list them in project.json.cutouts and pass --cutouts
to the renderer. At 960x540 a photographic cutout reads as a grey mass, so the drawn
brush-inked props in engine/js/props2d.js stay the default.
"""
from __future__ import annotations
import argparse, json, os
from pathlib import Path

INK = (0x38, 0x35, 0x33)          # engine ink
GREYS = ["#383533", "#78726C", "#86817A", "#807B74", "#817B73", "#7B756F"]
LIGHT = "#A8A29A"   # the lightest band, so a shaded photo still separates from the ink


def hex_rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="CC0 photo -> rembg cutout -> posterised -> brush-ink outline")
    ap.add_argument("src", help="source photograph (local file)")
    ap.add_argument("name", help="prop name, e.g. bank")
    ap.add_argument("--out", default="assets/props", help="output folder (default assets/props)")
    ap.add_argument("--scale", type=float, default=1.9, help="render scale recorded in the manifest")
    ap.add_argument("--ink", type=int, default=9, help="ink outline thickness in px")
    ap.add_argument("--levels", type=int, default=6, help="posterise bands across the grey palette")
    ap.add_argument("--tint", type=float, default=0.12, help="blend toward the mid grey (0 = keep the photo colour)")
    ap.add_argument("--alpha-floor", type=float, default=0.10,
                    help="rembg mask confidence below which a pixel is outside the crop (default 0.10)")
    ap.add_argument("--max-h", type=int, default=640, help="resize the cutout so its height is at most this (default 640)")
    a = ap.parse_args(argv)

    import numpy as np
    from PIL import Image, ImageFilter
    from rembg import remove

    src = Path(a.src)
    out_dir = Path(a.out); out_dir.mkdir(parents=True, exist_ok=True)

    # 1) strip the background (rembg returns RGBA when handed a PIL image)
    rgba = remove(Image.open(src).convert("RGB"), session=None).convert("RGBA")

    # rembg's mask on an ordinary photo is soft and uneven, so: crop on the loose mask (alpha>0.10),
    # take the luminance range from the confident part only (alpha>0.50), and keep a firmed version of
    # the soft mask for the edges. Using raw alpha for statistics lets transparent black pixels drag
    # the range to nothing, and thresholding hard breaks the object into pieces.
    alpha = np.asarray(rgba.getchannel("A"), dtype=np.float32) / 255.0
    loose = alpha > a.alpha_floor
    if not loose.any():
        raise SystemExit(f"{src}: rembg found no object above alpha {a.alpha_floor}")
    ys, xs = np.where(loose)
    box = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)
    rgba = rgba.crop(box)
    alpha = alpha[box[1]:box[3], box[0]:box[2]]
    if a.max_h and rgba.height > a.max_h:
        w = max(1, round(rgba.width * a.max_h / rgba.height))
        rgba = rgba.resize((w, a.max_h), Image.LANCZOS)
        alpha = np.asarray(Image.fromarray((alpha * 255).astype(np.uint8), "L")
                           .resize((w, a.max_h), Image.LANCZOS), dtype=np.float32) / 255.0

    # the mask arrives with speckle holes and stray islands: close the holes, then keep only
    # components big enough to be the object, so the prop reads as one solid thing in the frame
    from scipy import ndimage
    m = alpha > 0.45
    m = ndimage.binary_closing(m, structure=np.ones((5, 5)))
    lab, n_lab = ndimage.label(m)
    if n_lab > 1:
        sizes = ndimage.sum(m, lab, range(1, n_lab + 1))
        keep = np.isin(lab, [i + 1 for i, sz in enumerate(sizes) if sz >= 0.02 * m.sum()])
        m = keep | ndimage.binary_fill_holes(keep)
    m = ndimage.binary_fill_holes(m)
    soft = ndimage.gaussian_filter(m.astype(np.float32), 1.2)
    firmed = np.clip(soft * 1.6, 0.0, 1.0) ** 0.7
    a2 = firmed * 255.0
    solid = m

    rgb = np.asarray(rgba.convert("RGB"), dtype=np.float32)

    # 2) posterise the object's own luminance into the measured grey palette
    pal = np.array([hex_rgb(h) for h in GREYS + [LIGHT]], dtype=np.float32)
    pal = pal[np.argsort(pal @ np.array([0.299, 0.587, 0.114], dtype=np.float32))]
    lum = rgb @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
    lo, hi = np.percentile(lum[solid], [4, 96])
    n = np.clip((lum - lo) / max(1e-3, hi - lo), 0.0, 1.0)
    idx = np.clip((n * a.levels).astype(int), 0, a.levels - 1)
    ramp = pal[np.round(idx / max(1, a.levels - 1) * (len(pal) - 1)).astype(int)]
    mapped = ramp * (1.0 - a.tint) + pal[len(pal) // 2] * a.tint
    out = np.dstack([mapped, a2]).astype(np.uint8)

    # 4) brush-ink outline: dilate the alpha, fill the ring with ink
    if a.ink > 0:
        am = Image.fromarray(a2.astype(np.uint8), "L")   # the cropped, confident mask
        k = a.ink * 2 + 1
        dil = am.filter(ImageFilter.MaxFilter(k))
        ring = np.asarray(dil, dtype=np.int16) - np.asarray(am, dtype=np.int16)
        ink_mask = (ring > 8).astype(np.uint8)
        arr = out.astype(np.float32)
        for c in range(3):
            arr[..., c] = np.where(ink_mask > 0, INK[c], arr[..., c])
        arr[..., 3] = np.where(ink_mask > 0, 255, arr[..., 3])
        out = arr.astype(np.uint8)

    png = out_dir / f"{a.name}_cutout.png"
    Image.fromarray(out, "RGBA").save(png)

    # licence sidecar -> manifest
    side = src.with_suffix(".json")
    meta = json.load(open(side)) if side.exists() else {}
    man_p = out_dir / "manifest.json"
    man = json.load(open(man_p)) if man_p.exists() else {"_meta": {}, "props": {}}
    man.setdefault("props", {})[a.name] = {
        "file": png.name, "title": meta.get("title", src.stem), "creator": meta.get("creator", "unknown"),
        "license": meta.get("license", "unknown"), "source": meta.get("source", ""),
        "scale": a.scale, "ink": a.ink,
    }
    json.dump(man, open(man_p, "w"), indent=1)

    print(f"[cutout] {src} -> {png}  {Image.open(png).size[0]}x{Image.open(png).size[1]}  "
          f"ink {a.ink}px  licence {man['props'][a.name]['license']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
