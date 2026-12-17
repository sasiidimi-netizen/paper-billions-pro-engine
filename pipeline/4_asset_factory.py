"""
Stage 4 - asset factory.

Everything here is $0 and deterministic.

1. SFX are synthesised procedurally with numpy (no licensing, no downloads, byte
   identical on every run): whoosh_whip, pop, shutter, thud_slam, dust_puff,
   pen_write, tick, cash_ding, glass_clink, rain_loop.
2. Music stems are synthesised the same way: investigative_pulse, tension_riser,
   upbeat_ironic.
3. Fonts are fetched once from the Google Fonts repository (OFL/Apache, free) and
   cached; if the network is unavailable the engine falls back to a system font
   and says so in the manifest.
4. Prop and character art: real objects are fetched from Wikimedia Commons under
   CC0/public-domain licences, cut out with rembg (U2-Net ONNX, local), then
   wrapped in a uniform 3px #111111 cartoon outline with a subtle inner highlight
   using Pillow MaxFilter + alpha compositing. Character heads are drawn as flat
   vector-style shapes (the reference characters are simple flat forms), with the
   same 3px outline and swappable mouths for lip-flap states.
"""
from __future__ import annotations
import argparse, json, math, os, re, subprocess, sys, urllib.parse, urllib.request, wave
import numpy as np

SR = 44100

def _env(n, a=0.005, d=0.25, curve=3.0):
    t = np.linspace(0, 1, n, endpoint=False)
    at = max(1, int(a * SR)); dt = max(1, int(d * SR))
    e = np.ones(n)
    e[:at] = np.linspace(0, 1, at)
    if dt < n:
        e[-dt:] = np.linspace(1, 0, dt) ** curve
    return e

def _noise(n, rng):
    return rng.standard_normal(n)

def _band(x, lo, hi):
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    X[(f < lo) | (f > hi)] *= 0.02
    return np.fft.irfft(X, len(x))

def synth_sfx(name: str, rng) -> np.ndarray:
    if name == "whoosh_whip":
        n = int(0.34 * SR); x = _noise(n, rng)
        x = _band(x, 380, 5200)
        sweep = np.linspace(0.4, 1.9, n)
        x = x * np.sin(np.linspace(0, math.pi, n)) ** 1.4 * sweep
        x = np.convolve(x, np.ones(24) / 24, mode="same")
        return x * 0.55
    if name == "pop":
        n = int(0.13 * SR); t = np.arange(n) / SR
        f = 900 * np.exp(-t * 26) + 170
        x = np.sin(2 * math.pi * np.cumsum(f) / SR) * np.exp(-t * 34)
        return x * 0.7
    if name == "shutter":
        n = int(0.16 * SR); x = np.zeros(n)
        for off, amp in ((0, 1.0), (int(0.055 * SR), 0.7)):
            m = int(0.03 * SR); x[off:off + m] += _band(_noise(m, rng), 1500, 9000) * amp
        return x * 0.5 * _env(n, 0.001, 0.09)
    if name == "thud_slam":
        n = int(0.55 * SR); t = np.arange(n) / SR
        low = np.sin(2 * math.pi * (58 * np.exp(-t * 5) + 34) * t) * np.exp(-t * 7)
        click = _band(_noise(n, rng), 60, 900) * np.exp(-t * 26) * 0.35
        return (low * 0.9 + click) * 0.8
    if name == "dust_puff":
        n = int(0.42 * SR)
        x = _band(_noise(n, rng), 180, 2600) * np.exp(-np.arange(n) / SR * 9)
        return x * 0.32
    if name == "pen_write":
        n = int(0.7 * SR); x = _band(_noise(n, rng), 2200, 7000)
        mod = 0.5 + 0.5 * np.sin(2 * math.pi * 9 * np.arange(n) / SR)
        return x * mod * _env(n, 0.01, 0.4) * 0.3
    if name == "tick":
        n = int(0.055 * SR); x = _band(_noise(n, rng), 2500, 9000) * np.exp(-np.arange(n) / SR * 90)
        return x * 0.5
    if name == "cash_ding":
        n = int(0.9 * SR); t = np.arange(n) / SR
        x = (np.sin(2 * math.pi * 1318 * t) + 0.6 * np.sin(2 * math.pi * 1975 * t)) * np.exp(-t * 4.2)
        return x * 0.32
    if name == "glass_clink":
        n = int(0.5 * SR); t = np.arange(n) / SR
        x = sum(np.sin(2 * math.pi * f * t) * np.exp(-t * (7 + i)) for i, f in enumerate([2100, 3050, 4300]))
        return x * 0.22
    if name == "rain_loop":
        n = int(4.0 * SR); x = _band(_noise(n, rng), 400, 8000) * 0.5
        fade = int(0.25 * SR)
        x[:fade] *= np.linspace(0, 1, fade); x[-fade:] *= np.linspace(1, 0, fade)
        return x * 0.16
    n = int(0.2 * SR)
    return _noise(n, rng) * 0.1

def write_wav(path: str, x: np.ndarray, sr: int = SR):
    x = np.clip(x, -1, 1)
    d = (x * 32767).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
        w.writeframes(d.tobytes())

def synth_music(name: str, bars: int = 8, rng=None) -> np.ndarray:
    rng = rng or np.random.default_rng(11)
    bpm = {"investigative_pulse": 92, "tension_riser": 70, "upbeat_ironic": 118}[name]
    beat = 60 / bpm
    total = int(bars * 4 * beat * SR)
    out = np.zeros(total)
    root = {"investigative_pulse": 55.0, "tension_riser": 49.0, "upbeat_ironic": 65.4}[name]
    for i in range(int(bars * 4)):
        s = int(i * beat * SR); n = int(beat * SR * 0.9)
        if s + n > total: break
        t = np.arange(n) / SR
        amp = 0.42 if name != "tension_riser" else 0.3
        f = root * (1 if i % 4 else 1.5)
        out[s:s + n] += np.sin(2 * math.pi * f * t) * np.exp(-t * 5.5) * amp
    scale = [0, 3, 5, 7, 10] if name != "upbeat_ironic" else [0, 4, 7, 11]
    for i in range(int(bars * 8)):
        s = int(i * beat * SR / 2); n = int(beat * SR * 1.2)
        if s + n > total: break
        t = np.arange(n) / SR
        deg = scale[i % len(scale)]
        f = root * 4 * 2 ** (deg / 12)
        out[s:s + n] += np.sin(2 * math.pi * f * t) * np.exp(-t * (3.2 if name == "tension_riser" else 6)) * 0.13
    for i in range(int(bars * 8)):
        s = int(i * beat * SR / 2); n = int(0.03 * SR)
        if s + n > total: break
        out[s:s + n] += _band(_noise(n, rng), 6000, 14000) * 0.05
    if name == "tension_riser":
        n = total
        sweep = np.linspace(0.02, 0.16, n) * np.sin(2 * math.pi * np.cumsum(np.linspace(60, 900, n)) / SR)
        out += sweep
    out *= 0.9 / max(1e-6, np.abs(out).max())
    return out

def outline_alpha(im, px: int = 3, color=(17, 17, 17, 255)):
    from PIL import Image, ImageFilter
    im = im.convert("RGBA")
    a = im.split()[-1]
    grown = a.filter(ImageFilter.MaxFilter(px * 2 + 1))
    ring = Image.new("RGBA", im.size, color)
    ring.putalpha(grown)
    inner = Image.new("RGBA", im.size, (255, 255, 255, 46))
    inner.putalpha(a.point(lambda v: int(v * 0.28)))
    base = Image.alpha_composite(ring, im)
    return Image.alpha_composite(base, inner)

def stylize_flat(im, colors: int = 7):
    """Posterise a fetched photo down to flat fills so it sits inside the vector
    palette instead of reading as a photograph."""
    from PIL import Image, ImageEnhance, ImageOps
    im = im.convert("RGB")
    small = im.copy()
    small.thumbnail((760, 760))
    # a dull brass object on a dull background posterises into one flat mass;
    # stretch the tonal range first so the cutout keeps its silhouette detail
    small = ImageOps.autocontrast(small, cutoff=1)
    q = small.quantize(colors=max(colors, 9), method=Image.MEDIANCUT).convert("RGB")
    q = ImageEnhance.Color(q).enhance(1.35)
    q = ImageEnhance.Contrast(q).enhance(1.08)
    q = ImageEnhance.Brightness(q).enhance(1.06)
    # warm the result toward the measured palette (terracotta/ochre bias)
    r, g, b = q.split()
    r = r.point(lambda v: min(255, int(v * 1.10 + 8)))
    g = g.point(lambda v: min(255, int(v * 1.02 + 2)))
    b = b.point(lambda v: min(255, int(v * 0.88)))
    return Image.merge("RGB", (r, g, b))

def rembg_cut(path_in: str, path_out: str) -> bool:
    try:
        from rembg import remove
        from PIL import Image
        from PIL import Image as _I
        src = _I.open(path_in)
        if src.mode != "RGB":
            src = src.convert("RGB")
        src.thumbnail((1024, 1024))          # keep memory low on a 2 GB box
        cut = remove(src)
        if cut.mode == "RGBA":
            from PIL import Image as _I2
            alpha = cut.split()[-1]
            rgb = stylize_flat(cut.convert("RGB"))
            if rgb.size != cut.size:                      # stylize thumbnails, so match the alpha
                alpha = alpha.resize(rgb.size, _I2.LANCZOS)
            rgb.putalpha(alpha)
            cut = rgb
        outline_alpha(cut).save(path_out)
        return True
    except Exception as e:
        print(f"    rembg failed ({str(e)[:90]}); flat alpha outline only")
        try:
            from PIL import Image
            outline_alpha(Image.open(path_in).convert("RGBA")).save(path_out)
            return True
        except Exception:
            return False

def commons_search(term: str, limit: int = 4, allow_sharealike: bool = False) -> list:
    api = ("https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search"
           f"&gsrsearch={urllib.parse.quote(term)}&gsrnamespace=6&gsrlimit={limit}"
           "&prop=imageinfo&iiprop=url|extmetadata|size&iiurlwidth=900")
    req = urllib.request.Request(api, headers={"User-Agent": "paper-billions-engine/1.0"})
    with urllib.request.urlopen(req, timeout=25) as r:
        j = json.load(r)
    out = []
    for page in (j.get("query", {}).get("pages", {}) or {}).values():
        ii = (page.get("imageinfo") or [{}])[0]
        md = ii.get("extmetadata", {}) or {}
        lic = (md.get("LicenseShortName", {}) or {}).get("value", "")
        url = ii.get("thumburl") or ii.get("url")
        low = lic.lower()
        ok = any(k in low for k in ["cc0", "public domain", "pd-", "pdm"])
        if not ok and allow_sharealike and "cc by" in low:
            ok = True
        if not url or not ok:
            continue
        artist = ""
        try:
            artist = re.sub(r"<[^>]+>", "", (md.get("Artist", {}) or {}).get("value", ""))[:80]
        except Exception:
            artist = ""
        out.append({"title": page.get("title"), "url": url, "license": lic, "artist": artist})
    return out

def draw_head(path: str, skin: str, hair: str, shirt: str, variant: str, style: int = 0):
    """A round head with soft radial shading and a hair shape that differs per
    character, so a room full of people is not four copies of one face."""
    from PIL import Image, ImageDraw, ImageFilter
    S = 512
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    ink = (17, 17, 17, 255)
    skin_rgb = tuple(int(skin.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4))

    # head and neck only: the rig draws the torso, so a shirt baked in here
    # showed through as a second, differently coloured body
    d.rectangle([228, 330, 284, 392], fill=skin, outline=ink, width=8)

    face = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(face).ellipse([128, 96, 384, 352], fill=skin_rgb + (255,))
    shade = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(shade).ellipse([150, 120, 400, 370], fill=(0, 0, 0, 44))
    shade = shade.filter(ImageFilter.GaussianBlur(34))
    face = Image.alpha_composite(face, shade)
    hi = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(hi).ellipse([150, 108, 300, 220], fill=(255, 255, 255, 40))
    hi = hi.filter(ImageFilter.GaussianBlur(28))
    face = Image.alpha_composite(face, hi)
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).ellipse([128, 96, 384, 352], fill=255)
    im.paste(face, (0, 0), mask)
    d.ellipse([128, 96, 384, 352], outline=ink, width=8)

    d.ellipse([108, 214, 132, 262], fill=skin, outline=ink, width=8)
    d.ellipse([380, 214, 404, 262], fill=skin, outline=ink, width=8)

    if style % 4 == 0:
        d.chord([126, 84, 386, 300], 180, 360, fill=hair, outline=ink, width=8)
        d.polygon([(150, 176), (250, 120), (262, 150), (176, 196)], fill=hair)
    elif style % 4 == 1:
        d.chord([122, 78, 390, 310], 180, 360, fill=hair, outline=ink, width=8)
        d.ellipse([132, 150, 176, 214], fill=hair)
        d.ellipse([336, 150, 380, 214], fill=hair)
    elif style % 4 == 2:
        d.chord([120, 70, 392, 300], 178, 362, fill=hair, outline=ink, width=8)
        d.polygon([(150, 168), (206, 96), (300, 84), (356, 150), (330, 176), (188, 190)], fill=hair)
    else:                                               # bald with short sideburns
        d.ellipse([126, 226, 156, 288], fill=hair)
        d.ellipse([356, 226, 386, 288], fill=hair)

    d.ellipse([186, 208, 214, 236], fill=ink)
    d.ellipse([298, 208, 326, 236], fill=ink)
    d.ellipse([192, 212, 200, 222], fill=(255, 255, 255, 235))
    d.ellipse([304, 212, 312, 222], fill=(255, 255, 255, 235))
    d.line([180, 186, 220, 176], fill=ink, width=9)
    d.line([292, 176, 332, 186], fill=ink, width=9)
    if variant == "talk_open":
        d.ellipse([226, 274, 286, 314], fill=ink)
    elif variant == "shocked_o":
        d.ellipse([238, 268, 274, 322], fill=ink)
    else:
        d.line([232, 292, 280, 292], fill=ink, width=8)
    im.save(path)

def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--timeline", required=True)
    ap.add_argument("--tokens", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--online", action="store_true")
    ap.add_argument("--allow-cc-by-sa", action="store_true",
                    help="also accept CC BY / CC BY-SA art, with attribution recorded in the manifest")
    a = ap.parse_args(argv)
    tl = json.load(open(a.timeline))
    root = a.out
    for sub in ("sfx", "music", "fonts", "props", "heads"):
        os.makedirs(os.path.join(root, sub), exist_ok=True)
    rng = np.random.default_rng(7)
    manifest = {"sfx": [], "music": [], "props": [], "heads": [], "fonts": [], "notes": []}
    for name in ["whoosh_whip", "pop", "shutter", "thud_slam", "dust_puff", "pen_write",
                 "tick", "cash_ding", "glass_clink", "rain_loop"]:
        p = os.path.join(root, "sfx", f"{name}.wav")
        write_wav(p, synth_sfx(name, rng))
        manifest["sfx"].append({"name": name, "file": f"sfx/{name}.wav", "bytes": os.path.getsize(p)})
    for name in ["investigative_pulse", "tension_riser", "upbeat_ironic"]:
        p = os.path.join(root, "music", f"{name}.wav")
        write_wav(p, synth_music(name, rng=rng))
        manifest["music"].append({"name": name, "file": f"music/{name}.wav", "bytes": os.path.getsize(p)})
    fonts = [("PermanentMarker-Regular.ttf", "apache/permanentmarker/PermanentMarker-Regular.ttf"),
             ("Caveat-Regular.ttf", "ofl/caveat/Caveat%5Bwght%5D.ttf"),
             ("Oswald-Regular.ttf", "ofl/oswald/Oswald%5Bwght%5D.ttf"),
             ("Inter-Regular.ttf", "ofl/inter/Inter%5Bopsz,wght%5D.ttf")]
    for fn, path in fonts:
        dst = os.path.join(root, "fonts", fn)
        ok = os.path.exists(dst)
        if not ok and a.online:
            try:
                url = f"https://raw.githubusercontent.com/google/fonts/main/{path}"
                req = urllib.request.Request(url, headers={"User-Agent": "paper-billions-engine/1.0"})
                with urllib.request.urlopen(req, timeout=30) as r:
                    open(dst, "wb").write(r.read())
                ok = os.path.getsize(dst) > 5000
            except Exception as e:
                manifest["notes"].append(f"font {fn} unavailable: {str(e)[:80]}")
        if ok:
            manifest["fonts"].append({"file": f"fonts/{fn}", "bytes": os.path.getsize(dst)})
    skins = [("#E8C39E", "#2E2118", "#8FA87B"), ("#D9A97C", "#1B1B1B", "#B4562F"),
             ("#F0D0AE", "#4A2F1B", "#1F294B"), ("#C98D63", "#221610", "#E7CB7E")]
    CAST = ["CHAR_EVERYMAN", "CHAR_ANALYST", "CHAR_AUTHORITY", "CHAR_INSIDER"]
    CAS = {name: i for i, name in enumerate(CAST)}
    speakers = set(CAST) | {c["id"] for s in tl["shots"] for c in s.get("characters", [])}
    for i, sp in enumerate(sorted(speakers) or ["CHAR_EVERYMAN"]):
        sk, hr, sh = skins[i % len(skins)]
        for variant in ("closed", "talk_open", "shocked_o"):
            draw_head(os.path.join(root, "heads", f"{sp.lower()}_{variant}.png"), sk, hr, sh, variant,
                      style=CAS.get(sp, 0))
        manifest["heads"].append({"id": sp, "file": f"heads/{sp.lower()}_closed.png",
                                  "variants": ["closed", "talk_open", "shocked_o"]})
    wanted = sorted({p["kind"] for s in tl["shots"] for p in s.get("props", [])})
    sources_cfg = {}
    cfg_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "config", "asset_sources.json")
    if os.path.exists(cfg_path):
        sources_cfg = json.load(open(cfg_path))
    terms = sources_cfg.get("terms", {})
    never = set(sources_cfg.get("never_fetch", []))
    for kind in wanted:
        got = False
        if kind in never:
            manifest["notes"].append(f"prop {kind}: data prop, drawn live in React/SVG by design")
            continue
        # reuse a cached cutout if the factory already produced one (deterministic,
        # and it keeps a re-run from depending on the network)
        cached = os.path.join(root, "props", f"{kind}.png")
        meta_path = os.path.join(root, "props", f"{kind}.source.json")
        if os.path.exists(cached) and os.path.exists(meta_path):
            rec = json.load(open(meta_path))
            manifest["props"].append(rec)
            continue
        if a.online:
            try:
                for cand in commons_search(terms.get(kind, kind), 4, a.allow_cc_by_sa):
                    src = os.path.join(root, "props", f"_src_{kind}.img")
                    req = urllib.request.Request(cand["url"], headers={"User-Agent": "paper-billions-engine/1.0"})
                    with urllib.request.urlopen(req, timeout=30) as r:
                        open(src, "wb").write(r.read())
                    dst = os.path.join(root, "props", f"{kind}.png")
                    if rembg_cut(src, dst):
                        manifest["props"].append({"kind": kind, "file": f"props/{kind}.png",
                                                  "source": cand["title"], "license": cand["license"],
                                                  "artist": cand.get("artist", ""),
                                                  "attribution_required": "cc by" in cand["license"].lower(),
                                                  "outline_px": 3})
                        got = True
                        break
            except Exception as e:
                manifest["notes"].append(f"prop {kind} fetch failed: {str(e)[:80]}")
        if not got:
            manifest["notes"].append(f"prop {kind}: no CC0 raster, drawn natively in React/SVG")
    json.dump(manifest, open(os.path.join(root, "manifest.json"), "w"), indent=1)
    print(f"[4] sfx {len(manifest['sfx'])}, music {len(manifest['music'])}, fonts {len(manifest['fonts'])}, "
          f"heads {len(manifest['heads'])}, props {len(manifest['props'])}")
    for n in manifest["notes"]:
        print("    note:", n)
    return 0

if __name__ == "__main__":
    sys.exit(main())
