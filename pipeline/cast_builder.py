"""CAST BUILDER - themed character presets for any topic, generated from the 2D JSON rig.

The engine's people are data: cast/default.json holds designs made of headR, skin, body.style,
hair.style, glasses, hat, worldH and a small pose set (see engine/js/chars.js). A topic that names
roles the default cast does not have (a farmer, a founder, an engineer, a minister, a trader, a
soldier) used to fall through to an empty room. This module reads the roles out of the narration and
writes them as real cast members, so any topic gets people who fit it, with no hand editing.

Nothing here draws: it only emits designs in the schema the rig already reads.
"""
from __future__ import annotations
import hashlib
import json
import os
import re

# ---------------------------------------------------------------- where a head lands on screen
# One implementation, shared: the slot solver, the overlay dodger and tools/slotcheck.mjs all answer the same
# question - where does this person's head sit in this camera - so the answer is computed the same way here.
CH, FOOT = 1536, 1500          # the character canvas: head radius and eye line are in its pixels


def project(cam, p, W=1920, H=1080):
    """World point -> overlay pixel, for a camera {pos, look, fov} as the renderer builds it."""
    import math
    pos, look, fov = cam["pos"], cam["look"], cam.get("fov", 45)
    sub = lambda a, b: [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
    dot = lambda a, b: a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    cross = lambda a, b: [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
    n = lambda a: (lambda l: [v / l for v in a])(math.hypot(*a) or 1)
    f = n(sub(look, pos)); r = n(cross(f, [0, 1, 0])); u = cross(r, f)
    tanY = math.tan(fov * math.pi / 360); aspect = W / H
    v = sub(p, pos); z = dot(v, f)
    if z <= 0.02:
        return None
    nx = dot(v, r) / (z * tanY * aspect); ny = dot(v, u) / (z * tanY)
    return [(nx * 0.5 + 0.5) * W, (0.5 - ny * 0.5) * H]


def head_box(cam, pos_xyz, world_h=1.66, head_r=205, head_y=560, W=1920, H=1080, design=None):
    """A head on screen. design, when given, is the cast member's own design: an object's head sits lower and
    smaller than a person's, and measuring it as a person puts the wrong box on the wrong thing."""
    if design:
        head_r = design.get("headR") or head_r
        head_y = design.get("headY") or head_y
    """The screen box of a head: (l, t, r, b) in overlay pixels, or None when it is behind the lens."""
    x, y, z = pos_xyz[0], pos_xyz[1] if len(pos_xyz) > 1 else 0.0, pos_xyz[2]
    cy = y + world_h * (FOOT - head_y) / CH
    r = world_h * head_r / CH
    pts = [project(cam, [x - r, cy + r, z], W, H), project(cam, [x + r, cy + r, z], W, H),
           project(cam, [x - r, cy - r, z], W, H), project(cam, [x + r, cy - r, z], W, H)]
    if any(p is None for p in pts):
        return None
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    return min(xs), min(ys), max(xs), max(ys)


def body_box(cam, pos_xyz, world_h=1.66, W=1920, H=1080, head_r=205, head_y=560):
    """The whole figure on screen: the drawn ink, feet to the top of the hair.

    Measured against two rendered frames (one figure, known camera, empty-versus-figure diff): this box used to
    be the card's PLANE, which carries 23% of empty canvas above the hair and 2% below the feet, and it
    over-predicted the figure by 30% at both distances (52.8% of frame height measured, 68.7% predicted at
    z=2.45; 37.3% against 48.7% at z=3.6). A fit solved against the plane opens the frame for air."""
    x, y, z = pos_xyz[0], pos_xyz[1] if len(pos_xyz) > 1 else 0.0, pos_xyz[2]
    hw = world_h * 1024 / CH / 2.0               # the card is 1024 px wide for 1536 tall
    top = y + world_h * (FOOT - (head_y - head_r)) / CH     # the top of the hair, canvas y 355
    bot = y                                                  # the soles, canvas y 1500
    pts = [project(cam, [x - hw, top, z], W, H), project(cam, [x + hw, top, z], W, H),
           project(cam, [x - hw, bot, z], W, H), project(cam, [x + hw, bot, z], W, H)]
    if any(p is None for p in pts):
        return None
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    return min(xs), min(ys), max(xs), max(ys)


# ---------------------------------------------------------------- the role library
# One entry per role: the words that name it, the clothes that read as that job, and the palette.
# Colours are the engine's flat brush palette (muted, inkable), never pure primaries.
ROLES = {
    "farmer": dict(
        words=["farmer", "farmers", "peasant", "grower", "milkman", "cultivator", "rancher", "vintner"],
        body=("braces", "#b7a06a"), hair=("short", "#2f241d"), hat="widebrim", hat_color="#d9c48a",
        glasses=None, skin=["#c68a5a", "#a9713f"], worldH=1.70, prop=None),
    "worker": dict(
        words=["worker", "workers", "labourer", "laborer", "docker", "dockworker", "dockworkers", "longshoreman",
               "stevedore", "loader", "miner", "mechanic", "crew", "rigger", "trucker", "driver", "hauler"],
        body=("hoodie", "#5f6b4a"), hair=("short", "#33261f"), hat="hardhat", hat_color="#e0a92e",
        glasses=None, skin=["#c98f60", "#b07a4c"], worldH=1.72, prop=None),
    # a bench painter: the hands that painted watch dials work at a bench with a brush, so a beat that says
    # brush or dials gets this person, not the nearest labourer in a hard hat at a machine. bob hair and a
    # cardigan: the dial painters were women, and the set's own bench carries the brush.
    "dialpainter": dict(
        words=["brush", "brushes", "painter", "painters", "dial", "dials", "seamstress", "lip-pointed"],
        body=("cardigan", "#8a7a6a"), hair=("bob", "#3a2a20"), hat=None, hat_color=None,
        glasses=None, skin=["#e2b78d", "#c99a6e"], worldH=1.64, prop=None),
    # an engineer is a person at a bench in a shirt and tie, not a labourer in a hard hat: the hard hat belongs
    # to the worker role, and putting one on every profession made the whole cast look like a building site
    "engineer": dict(
        words=["engineer", "engineers", "technician", "designer", "architect", "inventor", "welder", "fitter"],
        body=("tie", "#4a6b8a"), hair=("short", "#2b2622"), hat=None, hat_color=None,
        glasses="#3a3a44", skin=["#d8a374", "#b8814f"], worldH=1.74, prop=None),
    # the people a company answers to: a suit, no hat, no tools
    "executive": dict(
        words=["executive", "executives", "boss", "bosses", "director", "directors", "chairman", "board",
               "shareholder", "shareholders", "manager", "managers"],
        body=("suit", "#333b4a"), hair=("short", "#4a4038"), hat=None, hat_color=None,
        glasses=None, skin=["#d9a877", "#c08b5c"], worldH=1.76, prop=None),
    "founder": dict(
        words=["founder", "entrepreneur", "ceo", "owner", "businessman", "industrialist", "tycoon"],
        body=("suit", "#3a4356"), hair=("short", "#2a2320"), hat=None, hat_color=None,
        glasses=None, skin=["#d9a877", "#c08b5c"], worldH=1.76, prop=None),
    "trader": dict(
        words=["trader", "traders", "broker", "dealer", "merchant", "banker", "buyer", "speculator"],
        body=("braces", "#6a6f7a"), hair=("short", "#241f1c"), hat=None, hat_color=None,
        glasses="#4a4a54", skin=["#dcae84", "#c2946a"], worldH=1.74, prop=None),
    "minister": dict(
        words=["minister", "politician", "president", "official", "senator", "governor", "secretary",
               "prime minister", "statesman", "diplomat"],
        body=("suit", "#2f3646"), hair=("short", "#8f8b86"), hat=None, hat_color=None,
        glasses=None, skin=["#d5a276", "#b98a5e"], worldH=1.76, prop=None),
    "soldier": dict(
        words=["soldier", "soldiers", "army", "troops", "officer", "general", "guard", "marine", "sailor"],
        body=("braces", "#5a6342"), hair=("short", "#2a211c"), hat="helmet", hat_color="#5c6a45",
        glasses=None, skin=["#c98f60", "#a9713f"], worldH=1.76, prop=None),
    "scientist": dict(
        words=["scientist", "scientists", "physicist", "chemist", "researcher", "professor", "doctor",
               "biologist", "astronomer", "mathematician"],
        body=("cardigan", "#8a7f9c"), hair=("short", "#3a2f28"), hat=None, hat_color=None,
        glasses="#4a4a54", skin=["#e0b48a", "#c79a6c"], worldH=1.72, prop=None),
    "pilot": dict(
        words=["pilot", "pilots", "astronaut", "aviator", "captain", "commander"],
        body=("hoodie", "#4b5a72"), hair=("short", "#2b2622"), hat="cap", hat_color="#39435a",
        glasses=None, skin=["#d8a374", "#b8814f"], worldH=1.74, prop=None),
    "teacher": dict(
        words=["teacher", "writer", "journalist", "reporter", "editor", "clerk", "student", "poet"],
        body=("cardigan", "#9a7f6a"), hair=("short", "#33261f"), hat=None, hat_color=None,
        glasses="#5a4a3a", skin=["#dcae84", "#c2946a"], worldH=1.70, prop=None),
}

# Two people per role read as a crowd; three starts to look like a cast of clones in a wide shot.
VARIANTS = 2
MAX_ROLES = 3

# where a person stands in a set: near enough to read, off the centre line so the set still reads
SLOTS = [
    {"pos": [-2.15, 0, 0.15], "rotY": 0.16},
    {"pos": [2.30, 0, -0.25], "rotY": -0.16},
    {"pos": [-3.9, 0, -2.4], "rotY": 0.1},
    {"pos": [4.0, 0, -2.8], "rotY": -0.1},
]

POSES = {
    "idle": {"armL": {"e": [330, 1020], "h": [372, 1180], "hand": "open"},
             "armR": {"e": [700, 1020], "h": [658, 1180], "hand": "open"},
             "tilt": 0.0, "lean": 0.0, "headDy": 0, "bob": 0, "eyes": "open"},
    "listen": {"use": "idle", "tilt": -0.05, "headDx": 26, "eyes": "open"},
    "lookUp": {"use": "idle", "tilt": -0.08, "headDy": -10, "look": [0.3, -1]},
    "point": {"use": "idle", "armR": {"e": [735, 900], "h": [830, 690], "hand": "open"}, "tilt": -0.05},
    "work": {"use": "idle", "lean": 0.07, "armL": {"e": [345, 900], "h": [430, 1000], "hand": "grip"},
             "armR": {"e": [690, 900], "h": [600, 1000], "hand": "grip"}, "tilt": 0.06},
}


def slots_for(cam):
    """Where a person stands in a set, worked out from that set's own camera.

    One slot table cannot fit every set: the desk camera sits a metre from the desk, the dairy camera is
    six metres back. The person goes between the camera and what it looks at, a little to one side, on the
    ground: in frame in a tight set and in frame in a wide one.
    """
    try:
        pos, look = cam[0], cam[1]
    except Exception:
        return SLOTS
    t = 0.95                                    # beside what the shot is looking at, not in front of the lens
    bx = look[0] + (pos[0] - look[0]) * t
    bz = look[2] + (pos[2] - look[2]) * t
    span = max(1.1, min(2.6, abs(bz - look[2]) * 0.9))
    return [{"pos": [bx - span, 0.0, bz], "rotY": 0.22},
            {"pos": [bx + span, 0.0, bz - 0.15], "rotY": -0.22},
            {"pos": [bx - span * 1.6, 0.0, bz - 0.4], "rotY": 0.14},
            {"pos": [bx + span * 1.6, 0.0, bz - 0.5], "rotY": -0.14}]


def _seed(*parts):
    return int(hashlib.sha1("|".join(str(p) for p in parts).encode()).hexdigest()[:8], 16)


def _shift(hex_color, k):
    """A small deterministic hue-free nudge, so two people in the same clothes are not identical."""
    h = hex_color.lstrip("#")
    r, g, b = (int(h[i:i + 2], 16) for i in (0, 2, 4))
    f = 1.0 + k
    return "#%02x%02x%02x" % tuple(max(0, min(255, int(c * f))) for c in (r, g, b))


def design_for(role, idx):
    """One cast member: a design in the rig's own schema, deterministic for (role, idx)."""
    R = ROLES[role]
    sd = _seed(role, idx)
    skin = R["skin"][sd % len(R["skin"])]
    body_style, body_color = R["body"]
    hair_style, hair_color = R["hair"]
    jitter = ((sd >> 3) % 7 - 3) / 100.0
    d = {
        "about": ("A %s the engine generated for this topic from the narration's own words. "
                  "No likeness of a real person." % role),
        "design": {
            "headR": 200 + (sd % 3) * 5,
            "headY": 560 + (sd % 2) * 12,
            "skin": skin,
            "body": {"top": 705, "bot": 1318, "w": 404 + (sd % 4) * 10,
                     "color": _shift(body_color, jitter), "style": body_style},
            "hair": {"style": hair_style, "color": hair_color},
            "legs": {"top": 1290, "foot": 1488, "shoe": "#3a2a26"},
            "eyeX": 0.31,
            "browY": 0.36,
            "armW": 2.7,
        },
        "worldH": R["worldH"] + (sd % 3) * 0.02,
        "light": {"x": 0.75, "y": 0.15, "color": "#ffd9a0", "rim": 0.9, "dark": 0.14},
        "talks": False,
        "blink": {"offset": sd % 70},
        "breath": {"rate": 2.1 + (sd % 5) * 0.1, "amp": 4, "phase": sd % 6},
        "tint": 1,
        "rest": "idle",
        "poses": dict(POSES),
    }
    if R["glasses"]:
        d["design"]["glasses"] = R["glasses"]
    if R.get("hat"):
        d["design"]["hat"] = {"style": R["hat"], "color": R["hat_color"]}
    if role in ("farmer", "worker", "soldier") and sd % 2 == 0:
        d["design"]["moustache"] = "#2b221c"
    return d


def roles_in(text):
    """Every role the text names, in the order it names them."""
    low = " " + re.sub(r"[^a-z0-9 ]+", " ", (text or "").lower()) + " "
    found = []
    for role, R in ROLES.items():
        for w in R["words"]:
            if re.search(r"\b%s\b" % re.escape(w), low):
                found.append(role)
                break
    return found


# Words that name a place rather than an organisation: a place is a set, not a character.
PLACES = {"america", "britain", "india", "china", "japan", "europe", "london", "new york", "mumbai", "kerala",
          "gujarat", "bombay", "delhi", "texas", "california", "hollywood", "wall street", "silicon valley"}


def declared_colour(texts, name):
    """A colour the script declares for this entity, if it declares one. Nothing else is used: a colour picked
    here would fight the name the moment the brand's own colour is not that."""
    for t in texts:
        for e in (t if isinstance(t, dict) else {}).get("entities") or []:
            if (e.get("name") or "").strip().lower() == name.lower():
                c = (e.get("color") or e.get("colour") or "").strip()
                if c:
                    return c if c.startswith("#") else "#" + c
    return None


def object_roles(texts, limit=2):
    """Named organisations and concepts that should act, not just be named.

    A capitalised proper noun that is not a person role and not a place, said more than once, is a thing the
    story is about: a company, a bank, a machine, a market. Those become object cast members - the rig's face on
    a logo slab or a coin - so a beat about the company has the company in it, and no story beat plays with
    nothing on screen that can act.
    """
    seen, counts = {}, {}
    for t in texts:
        for m in re.finditer(r"\b([A-Z][a-zA-Z0-9&'-]{2,})\b", t or ""):
            w = m.group(1)
            lw = w.lower()
            if lw in PLACES or lw in ("the", "but", "and", "today", "in"):
                continue
            if roles_in(w):
                continue
            seen.setdefault(lw, w)
            counts[lw] = counts.get(lw, 0) + 1
    picked = [k for k in sorted(counts, key=lambda k: (-counts[k], k)) if counts[k] >= 2][:limit]
    return [(seen[k], counts[k]) for k in picked]


NEUTRAL = "#8c8579"   # the rig's own neutral: an object with no declared colour wears this, never a guess


def object_design(name, shape="logo", seed=0, color=None):
    """A named thing as a rig character: a slab or a coin with the rig's face, in a colour of its own."""
    body = color or NEUTRAL
    # The face box is the object's own: the same numbers the drawing uses, so the framing gates measure the
    # thing that is actually on screen instead of a person standing in its place.
    # An object stands in a room the way a person does: its body is the person rig's torso height at the same
    # slot, and its face sits where the rig's head sits, so it neither fills the frame nor vanishes in it.
    # The rig draws a person from y=355 (top of the head) to y=1500 (feet). An object stands the same way:
    # its silhouette fills the same span of the canvas, so at one world height it is a figure's size on screen.
    w, top, bot = 360, 355, 1500
    if shape == "coin":
        head_r = int(w * 0.46)
        head_y = bot - int((bot - top) * 0.46)
    else:
        head_r = int(w * 0.46)
        head_y = 560
    return {
        "about": "%s, cast as an object: a %s with the rig's face. Not a likeness." % (name, shape),
        "design": {"object": shape, "headR": head_r, "headY": head_y,
                   "body": {"top": top, "bot": bot, "w": w, "color": body}, "sign": name},
        "worldH": 1.66,
        "light": {"x": 0.75, "y": 0.15, "color": "#ffd9a0", "rim": 0.9, "dark": 0.14},
        "talks": False, "blink": {"offset": seed % 70}, "breath": {"rate": 2.0, "amp": 3, "phase": seed % 6},
        "tint": 1, "rest": "idle",
        "poses": {"idle": {"eyes": "wide", "brows": "neutral", "mouth": "X"},
                  "listen": {"eyes": "wide", "brows": "up", "mouth": "X"},
                  "pleased": {"eyes": "happy", "brows": "up", "mouth": "bigSmile"},
                  "worried": {"eyes": "wide", "brows": "worried", "mouth": "frown"},
                  "angry": {"eyes": "wide", "brows": "angry", "mouth": "flat"},
                  "shocked": {"eyes": "pin", "brows": "up", "mouth": "OO"}},
    }


def build(texts, limit=MAX_ROLES, entities=None):
    """Pick the topic's roles by how often the narration names them, and write their designs.

    texts: the beats (or any narration text) as a list of strings.
    returns: {castId: design} plus {role: [castIds]} under "_roles".
    """
    counts = {}
    for t in texts:
        for r in roles_in(t):
            counts[r] = counts.get(r, 0) + 1
    order = sorted(counts, key=lambda r: (-counts[r], r))[:limit]
    cast, roles, names = {}, {}, {}
    objs = object_roles(texts)
    for i, (name, n) in enumerate(objs):
        cid = "obj_%s" % re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")
        cast[cid] = object_design(name, "logo" if i % 2 == 0 else "coin", seed=i * 17,
                                  color=declared_colour(entities or [], name))
        roles.setdefault("_objects", []).append(cid)
        names[cid] = name
    for role in order:
        ids = []
        for i in range(VARIANTS):
            cid = "%s%d" % (role, i + 1)
            cast[cid] = design_for(role, i)
            ids.append(cid)
        roles[role] = ids
    return {"_roles": roles, "_object_names": names, **cast}


def write(project_dir, built):
    """Write the plan from build() into the project as cast.json, merged over the default cast.

    render_chunks loads project.json "cast" (a file next to the project) and merges the shipped default
    cast underneath, so a project carries only what its topic added.
    """
    built = dict(built)
    roles = built.pop("_roles", {})
    built.pop("_object_names", None)
    if not roles:
        return {}, {}
    base_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "cast", "default.json")
    try:
        base = json.load(open(base_path))
    except Exception:
        base = {}
    out = {**base, **built}
    os.makedirs(project_dir, exist_ok=True)
    json.dump(out, open(os.path.join(project_dir, "cast.json"), "w"), indent=1)
    return roles, out
