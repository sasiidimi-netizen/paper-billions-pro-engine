# Paper Billions engine, for the coding agent who authors the film

Read `SKILL.md` first, then `reference/scene-format.md`. This file tells you what the engine is, how to
drive it, and what you must not change. `README.md` in this same folder describes the retired v5 system and its set
templates: it is kept for history and is not a description of the engine you have.

## What this is

A drawing engine for a short documentary film. It renders three.js scenes in a locked visual style: flat cel fill,
brush ink outlines, a harvested palette, and hand-drawn lettering. It is a **toolkit**, not a template. There is no
set library and no room to look up: every room, prop, light and person in a frame is declared in a **scene description**
(JSON), and the engine builds it. You write the descriptions. The engine decides how they look.

    engine/js/scene.js        reads a description and builds a THREE scene (the whole contract)
    engine/js/scenerender.js  renders one frame of it (the still path)
    engine/js/main.js         the film runtime: shots, camera moves, whip transitions, grade, ink, text cards
    engine/js/timeline.js     turns a shot list into frame times
    engine/js/chars.js        the cast construction (a figure is a rig, adjusted by parameters)
    engine/js/overlay.js      the brush alphabet used for every piece of text
    engine/js/toon.js         the flat-shaded materials, boxes, cylinders, lathe, glow, palette resolution
    engine/js/ink.js          the screen-space brush ink pass
    engine/js/anim.js         interpolation
    engine/js/brush.js        the brush strokes the alphabet is drawn from

## The two commands

**One scene description to one rendered frame:**

    node tools/render_scene.mjs --scene path/to/scene.json --out path/to/frame.png --size 1920x1080

**A shot list to a finished film.** A project folder holds `project.json`, `shots.json` and `out/timeline/voice.json`:

    node tools/render_chunks.mjs --project projects/<name> --out projects/<name>/out/frames --size 1920x1080 --fmt jpg
    python3 tools/encode.py projects/<name> --fps 24

`examples/worked-example/` is the smallest complete example of a scene description: `scene.json`, `frame.png`, an
annotated `worked-example.png` sheet, and a README explaining each block. `projects/bridge/` is a complete three-shot
proof film (7.2 s, one description per shot, a `shots.json` cut, a music bed) included so you can see the shape of a
finished project. It is a proof, not a starting point: do not copy its rooms into your film.

`project.json` declares its rooms as scene descriptions:

    "sets": {
      "shop": { "kind": "scene", "desc": { ...the scene description object... }, "ink": { "far": 20, "width": 1.4 } }
    }

`shots.json` is the cut: one entry per shot with `id`, `start` (seconds), `set`, `cam` (`pos`, `look`, `fov`), `move`
(`push`, `pan`), `mood`, and `whipIn` where a shot should arrive on a whip.

## Dependencies

- **Node 22.12 or newer.** `npm install` in the repo root, then the two commands above work.
- `three` 0.170.0 (the engine imports it through the import map in `engine/index.html`).
- `puppeteer` 25.x driving a Chrome or Chromium on the machine (`CHROME_PATH` overrides the default
  `/usr/bin/google-chrome`). Frames are rendered headless; no GPU is required, a software GL stack is fine and slow.
- Python 3.10+ for `tools/encode.py` and the optional pipeline stages, with `ffmpeg` on `PATH` (or `FFMPEG`).
- The pipeline stages under `pipeline/` (research, TTS, audio mix) additionally want `requirements.txt`; they are not
  needed to author scenes or render.

## What you may touch

Everything that is content: scene descriptions, `shots.json`, `project.json`, scripts, the palette *choice* of roles,
cast designs, the shot breakdown, the timing, the narration text.

## What you must not touch

- **No templates and no set library.** Do not add a table, registry, enum or lookup that maps a word, a beat or a
  topic to a room. If a scene needs a room, write the room in the description.
- **No topic-specific default in shared code.** Nothing in `engine/`, `tools/` or `pipeline/` may know about a
  particular film, company, person or place. Topic lives in the description, never in the engine.
- **No literal colour.** Every colour is a palette role (`"tone": "wood:1"`). A hex throws on purpose.
- **No new drawing path for one prop.** If the format cannot express it, report the missing field, or use the `shape`
  item (a declared polygon) or the `lathe` item (a declared profile). Do not add a special case to `scene.js`.
- **No fonts for on-screen text.** All text and every sign face uses the brush alphabet in `overlay.js`.
- **No clipped word.** A board's lettering is fitted by the engine and refuses to be drawn when it cannot fit, so a
  sign that needs a longer word needs a wider board, not a smaller font. `node tools/textfit.mjs` measures a string
  against a box before you render.
- **No AI wording anywhere on screen.** No "AI generated", no tool credit, no watermark, no disclaimer.

## The style law, stated as law

1. **Flat cel fill with an 8 to 12 percent rim on the key side.** A form is a flat fill, a darker flat shadow, and a
   rim that is 8 to 12 percent of the form's width, on the side the key light comes from. No gradients across a form,
   no specular, no photographic shading. `litFill` in `chars.js` and `mat`/`toon.js` already do this; use them.
2. **The brush alphabet for all text and sign faces.** Titles, dates, labels and signage are drawn with the hand
   alphabet in `overlay.js` (or painted on a `sign` item), never with a font file.
3. **Luma band 0.28 to 0.45** for mean frame brightness. A beat that is genuinely night, or a genuinely dark interior,
   may go below it, and then you say so in the description's own comment. Never darken a frame to chase a look.
4. **One dominant light per beat.** A practical with an intensity, a range and a falloff, and a region of the frame that
   receives none of it. A room's base of light is `ambient`/`key`/`fill`/`bounce`; the practical is what the eye believes.
5. **A figure is cast, not drawn.** A height in metres, a place, a facing, and a `design` that adjusts the rig. Likeness
   comes from silhouette plus two or three recognisable things. A face only carries a likeness in a close shot.
6. **A word on a board is never clipped, and a prop stands on the floor.** The board is fixed and the lettering
   flexes, down to 34% of the size you asked for, and then it refuses. `at` is the base of a slab, cyl, cone or sign,
   so a table is a top plus legs; a top on its own is a floating plank.
7. **Never a template.** See above. This is the rule the whole engine exists to enforce.

## Verify before you call it done

    python3 tools/editcheck.py projects/<name>    # cut lengths and change rate
    python3 tools/audiocheck.py projects/<name>   # loudness, stereo, no noise tone
    python3 tools/visual_qa.py  projects/<name>   # frame-level checks
    python3 tools/framegate.py  projects/<name>   # the gate that fails a frame that breaks the law

A single still is checked on its own, against the luma band under both BT.601 and BT.709 weightings, and it fails
when either one is outside 0.28-0.45 unless the description itself declares `"dark": true` or `"mood": "night"`:

    python3 tools/framegate.py --still examples/worked-example/frame.png --desc examples/worked-example/scene.json

That one call runs rule 5 (luma band) and rule 6 (every sign board in the description is re-measured in the brush
alphabet, so a clipped word fails a frame that has already been drawn). `examples/sign-fit/` holds a board that fits
and `too-long.json`, the same board with a string that cannot, which throws when you render it.

A check that cannot fail is not a check. If a gate reads nothing, it must fail, not pass.
