#!/usr/bin/env python3
"""section_qa.py : per-section frame QA.

  section_qa.py --project projects/netflix                 # list the sections and their shots
  section_qa.py --project projects/netflix --section 2     # render one still per shot in section 2 and measure it
  section_qa.py --project projects/netflix --section all --json

A section is a run of shots between title cards: the film's own beats, so a section can be built, rendered and
judged on its own instead of judging a 40-second film as one thing. For each shot it renders the still at the
shot's middle frame (render_chunks.mjs --still) and measures it: median luma, black share, saturation, edge
density. A shot fails when the frame is black (nothing rendered), flat (no edges: an empty plate) or blown
(median luma above 0.92).
"""
import argparse, json, os, subprocess, sys
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FF = os.environ.get("FFMPEG", "ffmpeg")
if not os.path.exists(FF):
    FF = "ffmpeg"


def sections(shots):
    out, cur = [], []
    for s in shots:
        if s.get("type") == "card":
            if cur:
                out.append(cur); cur = []
        else:
            cur.append(s)
    if cur:
        out.append(cur)
    return out


def measure(png):
    probe = subprocess.run([FF, "-hide_banner", "-i", png], capture_output=True, text=True).stderr
    import re
    m = re.search(r", (\d{2,5})x(\d{2,5})", probe)
    w, h = int(m.group(1)), int(m.group(2))
    raw = subprocess.run([FF, "-v", "error", "-i", png, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                         capture_output=True, check=True).stdout
    a = np.frombuffer(raw, np.uint8).reshape(h, w, 3).astype(np.float64) / 255.0
    luma = 0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]
    gx = np.abs(np.diff(luma, axis=1)).mean()
    gy = np.abs(np.diff(luma, axis=0)).mean()
    sat = float((a.max(2) - a.min(2)).mean())
    return {"median_luma": round(float(np.median(luma)), 3), "black_share": round(float((luma < 0.02).mean()), 3),
            "saturation": round(sat, 3), "edge": round(float(gx + gy), 4), "size": [w, h]}


def project_cam(cam, w, h):
    """The camera as a pinhole, so a world point can be turned into a pixel.

    Judging a frame by its median luma punishes a night wide for being night: most of a 1920-wide stage is meant to
    be dark, and the average is dominated by the parts nobody is looking at. What matters is whether the subject
    is legible, so the check has to know where the subject is.
    """
    pos = np.array(cam.get("pos", [0, 1.5, 3.5]), float)
    look = np.array(cam.get("look", [0, 1.2, 0]), float)
    fwd = look - pos
    n = np.linalg.norm(fwd)
    if n < 1e-6:
        return None
    fwd /= n
    up = np.array([0.0, 1.0, 0.0])
    right = np.cross(fwd, up)
    rn = np.linalg.norm(right)
    if rn < 1e-6:
        return None
    right /= rn
    up2 = np.cross(right, fwd)
    fov = float(cam.get("fov", 46))
    t = np.tan(np.radians(fov) / 2.0)
    aspect = w / float(h)

    def to_px(p):
        d = np.array(p, float) - pos
        z = float(np.dot(d, fwd))
        if z <= 0.01:
            return None
        x = float(np.dot(d, right)) / (z * t * aspect)
        y = float(np.dot(d, up2)) / (z * t)
        return ((x + 1) / 2 * w, (1 - y) / 2 * h)
    return to_px


def region_metrics(luma, box):
    x0, y0, x1, y1 = [int(max(0, v)) for v in box]
    x1 = min(x1, luma.shape[1]); y1 = min(y1, luma.shape[0])
    if x1 - x0 < 8 or y1 - y0 < 8:
        return None
    r = luma[y0:y1, x0:x1]
    gx = np.abs(np.diff(r, axis=1)).mean() if r.shape[1] > 1 else 0.0
    gy = np.abs(np.diff(r, axis=0)).mean() if r.shape[0] > 1 else 0.0
    return {"mean": round(float(r.mean()), 3), "std": round(float(r.std()), 3),
            "edge": round(float(gx + gy), 4), "px": [x0, y0, x1, y1]}


def verdict(m, subj=None):
    """Black is a blank render. Flat is an empty plate. A dark graded wide is neither."""
    if m["median_luma"] < 0.02 and m["black_share"] > 0.97:
        return "black"                       # almost no pixel clears the floor: nothing was rendered
    if m["median_luma"] > 0.92 and m["edge"] < 0.002:
        return "blown"
    if subj is None:
        # no subject found: fall back to the whole frame, but only for a frame with nothing in it at all
        return "flat" if (m["edge"] < 0.0015 and m["median_luma"] < 0.05) else "ok"
    # the subject is what the shot is about: it has to be legible, meaning local contrast and some detail
    if subj["mean"] < 0.05:
        return "subject_dark"
    if subj["std"] < 0.035 and subj["edge"] < 0.004:
        return "subject_flat"
    return "ok"


def subject_region(proj, shot, size, png):
    """Where the thing the shot is about actually is, in pixels.

    A number prop carries its own overlay position, so that is the subject when the shot has one. Otherwise the
    subject is the figure in the shot: the cast position the project gives that set, projected through the shot's
    own camera. The region is a box around it, wide enough to hold a head and a torso.
    """
    w, h = size
    for p in (shot.get("props2d") or []):
        if p.get("kind") in ("counter", "gauge", "chart", "receipt", "scale", "lowerthird", "tagcaption"):
            x, y = float(p.get("x", w / 2)) / 1920.0 * w, float(p.get("y", h / 2)) / 1080.0 * h
            bw = 0.30 * w
            return region_metrics(measure_luma(png), (x - bw / 2, y - 0.14 * h, x + bw / 2, y + 0.14 * h))
    cast = ((json.load(open(os.path.join(proj, "project.json"))).get("sets") or {}).get(shot.get("set")) or {}).get("cast") or {}
    cam = shot.get("cam") or {}
    to_px = project_cam(cam, w, h)
    if not to_px or not cast:
        return None
    best = None
    for cid, c in cast.items():
        if str(cid).startswith("obj_"):
            continue
        pos = c.get("pos") or [0, 0, 0]
        worldH = float(c.get("worldH") or 1.65)
        head = to_px([pos[0], worldH * 0.85, pos[2]])
        feet = to_px([pos[0], 0.02, pos[2]])
        if not head or not feet:
            continue
        dist = abs(head[1] - feet[1])
        if best is None or dist > best[0]:
            best = (dist, head, feet)
    if not best:
        return None
    _, head, feet = best
    half = max(90.0, best[0] * 0.75)
    return region_metrics(measure_luma(png), (head[0] - half, head[1] - 0.25 * best[0],
                                              head[0] + half, feet[1] + 0.1 * best[0]))


_LUMA_CACHE = {}


def measure_luma(png):
    if png in _LUMA_CACHE:
        return _LUMA_CACHE[png]
    probe = subprocess.run([FF, "-hide_banner", "-i", png], capture_output=True, text=True).stderr
    import re
    m = re.search(r", (\d{2,5})x(\d{2,5})", probe)
    w, h = int(m.group(1)), int(m.group(2))
    raw = subprocess.run([FF, "-v", "error", "-i", png, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                         capture_output=True, check=True).stdout
    a = np.frombuffer(raw, np.uint8).reshape(h, w, 3).astype(np.float64) / 255.0
    luma = 0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]
    _LUMA_CACHE[png] = luma
    return luma


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", required=True)
    ap.add_argument("--section", default=None)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    proj = os.path.abspath(a.project)
    sp = os.path.join(proj, "shots.json")
    if not os.path.exists(sp):
        sys.exit(f"error: {sp} not found (run the briefs stage first)")
    shots = [s for s in json.load(open(sp))["shots"] if s.get("start") is not None]
    # the section builder's own files are the definition of a section when they exist, so QA judges exactly the
    # sections the builder produced instead of a second guess at where a section starts
    sdir = os.path.join(proj, "out", "sections")
    built = sorted((d for d in os.listdir(sdir) if d.startswith("section")), key=lambda d: int(d[7:])) \
        if os.path.isdir(sdir) else []
    if built:
        secs = [[x for x in json.load(open(os.path.join(sdir, d, "briefs.json")))["shots"] if x.get("type") != "card"]
                for d in built]
        secs = [x for x in secs if x]
    else:
        secs = sections(shots)
    fps = json.load(open(os.path.join(proj, "project.json"))).get("fps", 30)
    if a.section is None:
        for i, sec in enumerate(secs, 1):
            print(f"section {i}: {len(sec)} shots, {sec[0]['id']}..{sec[-1]['id']}, "
                  f"{sec[0]['start']:.2f}s to {sec[-1]['start']:.2f}s")
        return 0
    want = list(range(1, len(secs) + 1)) if a.section == "all" else [int(a.section)]
    report = {"project": os.path.basename(proj), "sections": []}
    bad = 0
    for n in want:
        if not (1 <= n <= len(secs)):
            sys.exit(f"error: no section {n} (the film has {len(secs)})")
        sec = secs[n - 1]
        outdir = os.path.join(proj, "out", "sections", f"section{n}")
        os.makedirs(outdir, exist_ok=True)
        frames = []
        for s in sec:
            frames.append(int(round((s["start"] + 0.5 * (s.get("dur") or 1.0)) * fps)) if s.get("dur")
                          else int(round((s["start"] * fps) + 8)))
        subprocess.run(["node", os.path.join(ROOT, "tools", "render_chunks.mjs"), "--project", proj,
                        "--still", ",".join(str(f) for f in frames), "--out", outdir], check=True,
                       stdout=subprocess.DEVNULL)
        rows = []
        for s, f in zip(sec, frames):
            png = os.path.join(outdir, f"f{f:05d}.png")
            if not os.path.exists(png):
                rows.append({"shot": s["id"], "frame": f, "verdict": "missing"}); bad += 1; continue
            m = measure(png)
            subj = subject_region(proj, s, m["size"], png)
            v = verdict(m, subj)
            # a camera below a standing person's eye cannot show a room: it shows a slab of furniture, which is a
            # framing failure the picture numbers cannot see on their own
            cy = (s.get("cam") or {}).get("pos", [0, 0, 0])[1]
            fov = (s.get("cam") or {}).get("fov", 0)
            if cy < 1.30:
                v = "cam_low"
            if v != "ok":
                bad += 1
            rows.append({"shot": s["id"], "frame": f, "still": png, **m, "subject": subj,
                         "cam_y": cy, "fov": fov, "verdict": v})
        report["sections"].append({"section": n, "shots": rows})
        if not a.json:
            print(f"section {n}: {len(rows)} shots")
            for r in rows:
                print(f"  {r['shot']} f{r['frame']:05d} {r['verdict']:8s} luma {r.get('median_luma')} "
                      f"black {r.get('black_share')} sat {r.get('saturation')} edge {r.get('edge')} "
                      f"cam_y {r.get('cam_y')} fov {r.get('fov')}")
    report["ok"] = bad == 0
    json.dump(report, open(os.path.join(proj, "out", "sections", "qa.json"), "w"), indent=1)
    if a.json:
        print(json.dumps(report, indent=1))
    print(f"section_qa: {'PASS' if bad == 0 else f'{bad} shot(s) flagged'}")
    return 0 if bad == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
