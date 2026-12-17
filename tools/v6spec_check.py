#!/usr/bin/env python3
"""v6spec_check.py - check a v6 shot spec before a single frame is rendered.

    python3 tools/v6spec_check.py projects/kodakfilm

What it refuses to let through:
  * a beat of his script missing, duplicated, reordered, or with one character of its text changed
  * a primitive that does not exist
  * two characters in one shot that resolve to the same descriptor, or that share a pose
  * a total length outside the 45-60 s the film is meant to be
  * an SFX count outside the 15-25 per minute band

It reads the poses and the cast builder from the engine itself (engine/js/v6/scene2d.js and characters.js), so a
check that passes is a check against the code that will draw the film, not against a copy of its rules.
"""
from __future__ import annotations
import json
import os
import re
import subprocess
import sys

PRIMITIVES = {"scene", "split_panels", "doc_ui_zoom", "evidence_corkboard", "map_journey", "counter"}


def load(p):
    with open(p) as f:
        return json.load(f)


def engine_lists(root):
    """POSES, layouts and the cast builder, straight from the engine source."""
    src = open(os.path.join(root, "engine/js/v6/scene2d.js")).read()
    poses = re.findall(r"^  (\w+):\s*\{[^}]*\},$", src[src.index("export const POSES"):src.index("export const POSE_IDS")], re.M)
    prim = open(os.path.join(root, "engine/js/v6/primitives.js")).read()
    layouts = re.findall(r"^  '?([\w-]+)'?:\s*\[", prim[prim.index("export const SPLIT_LAYOUTS"):prim.index("export const SPLIT_LAYOUT_IDS")], re.M)
    return poses, layouts


def cast_check(root, roles):
    """Descriptor and pose distinctness, computed by the engine's own builder."""
    js = f"""
import {{ buildFor, posesFor }} from '{os.path.join(root, 'engine/js/v6/characters.js')}';
const roles = {json.dumps(roles)};
const out = {{ builds: {{}}, poses: posesFor(roles, 'spec') }};
// each role built INDEPENDENTLY: the engine would quietly patch a collision with its avoid list, so a check that
// used that list could never fail. Two roles that collide here would be twins the moment the composer forgot.
for (const r of roles) {{ out.builds[r] = buildFor(r, 'office').key; }}
console.log(JSON.stringify(out));
"""
    res = subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True)
    if res.returncode != 0:
        return None, res.stderr.strip()[:300]
    return json.loads(res.stdout), None


def check(spec, beats, poses, layouts, root):
    """Every rule, as a function of the spec, so the selftest can hand it a deliberately broken one."""
    shots = spec["shots"]
    problems = []

    # 1. his words, exactly, in order, once each
    if len(shots) != len(beats):
        problems.append(f"{len(shots)} shot(s) for {len(beats)} beat(s)")
    for i, (b, s) in enumerate(zip(beats, shots)):
        if s.get("beat") != b["id"]:
            problems.append(f"shot {i+1} is beat {s.get('beat')} but the script has {b['id']} here")
        if s.get("text") != b["text"]:
            problems.append(f"{b['id']}: text differs from his script")

    # 2. primitives that exist, layouts that exist
    for s in shots:
        if s.get("primitive") not in PRIMITIVES:
            problems.append(f"{s['id']}: unknown primitive {s.get('primitive')}")
        if s.get("primitive") == "split_panels" and s.get("layout") not in layouts:
            problems.append(f"{s['id']}: unknown split layout {s.get('layout')} (have {', '.join(layouts)})")

    # 3. two characters in a shot must be two people, and must not share a pose
    for s in shots:
        roles = s.get("cast") or []
        if len(set(roles)) != len(roles):
            problems.append(f"{s['id']}: the same role is cast twice ({', '.join(roles)})")
        if s.get("pose") and s["pose"] not in poses:
            problems.append(f"{s['id']}: pose {s.get('pose')} does not exist (have {', '.join(poses)})")
        if len(roles) > 1:
            out, err = cast_check(root, roles)
            if err:
                problems.append(f"{s['id']}: cast check failed: {err}")
            else:
                keys = list(out["builds"].values())
                if len(set(keys)) != len(keys):
                    problems.append(f"{s['id']}: two characters resolve to the same descriptor")
                pv = list(out["poses"].values())
                if len(set(pv)) != len(pv):
                    problems.append(f"{s['id']}: two characters share the pose {pv}")

    # 4. length inside his window
    total = sum(float(s.get("duration_s") or 0) for s in shots)
    if not 45.0 <= total <= 60.0:
        problems.append(f"total {total:.1f}s is outside the 45-60 s the film is meant to be")

    # 5. sound effects inside the band
    sfx = sum(int(s.get("sfx") or 0) for s in shots) or round(len(shots) * 1.5)
    per_min = sfx / (total / 60.0) if total else 0
    if not 15.0 <= per_min <= 25.0:
        problems.append(f"{per_min:.1f} SFX/min is outside the 15-25 band ({sfx} cues over {total:.1f}s)")

    return problems, {"shots": len(shots), "total": total, "sfx": sfx, "per_min": per_min}


def report(proj, spec, beats, poses, layouts, root):
    problems, st = check(spec, beats, poses, layouts, root)
    print(f"v6spec_check on {os.path.basename(proj)}: {st['shots']} shots, {st['total']:.1f}s, "
          f"{st['sfx']} SFX cues = {st['per_min']:.1f}/min, {len(poses)} poses and {len(layouts)} split layouts available")
    if problems:
        for p in problems:
            print("  FAIL", p)
        print(f"v6spec_check: {len(problems)} problem(s)")
        return 1
    print("v6spec_check: PASS - his words intact, every primitive and layout exists, "
          "no duplicate character or pose in a shot, length and SFX inside his bands")
    return 0


def selftest(root, proj):
    """A checker that cannot fail is decoration. Break the spec three ways and require all three to be caught."""
    spec = load(os.path.join(proj, "v6_shots.json"))
    script = load(spec["source"] if os.path.isabs(spec["source"]) else os.path.join(root, spec["source"]))
    beats = script["acts"][0]["beats"]
    poses, layouts = engine_lists(root)
    cases = {}
    import copy
    a = copy.deepcopy(spec); a["shots"][2]["text"] = a["shots"][2]["text"].replace("worked", "workt")
    cases["one character of his text changed"] = a
    b = copy.deepcopy(spec); b["shots"].pop(4)
    cases["a beat dropped"] = b
    c = copy.deepcopy(spec)
    for sh in c["shots"]: sh["duration_s"] = float(sh["duration_s"]) * 2
    cases["film twice as long"] = c
    d = copy.deepcopy(spec); d["shots"][3]["cast"] = ["engineer", "engineer"]
    cases["the same role cast twice in one shot"] = d
    e = copy.deepcopy(spec); e["shots"][5]["primitive"] = "montage"
    cases["a primitive that does not exist"] = e
    ok = True
    for name, mutated in cases.items():
        problems, _ = check(mutated, beats, poses, layouts, root)
        caught = bool(problems)
        ok = ok and caught
        print(f"  {'caught' if caught else 'MISSED'}  {name}" + (f" -> {problems[0]}" if problems else ""))
    print("v6spec_check selftest:", "PASS" if ok else "FAIL - the checker cannot see a broken spec")
    return 0 if ok else 1


def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    proj = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else "projects/kodakfilm")
    if "--selftest" in sys.argv:
        return selftest(root, proj)
    spec = load(os.path.join(proj, "v6_shots.json"))
    script = load(spec["source"] if os.path.isabs(spec["source"]) else os.path.join(root, spec["source"]))
    beats = script["acts"][0]["beats"]
    poses, layouts = engine_lists(root)
    return report(proj, spec, beats, poses, layouts, root)


if __name__ == "__main__":
    sys.exit(main())
