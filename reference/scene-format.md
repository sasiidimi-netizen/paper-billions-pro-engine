# Scene description format

A scene description is a JSON object. It is the whole contract between whoever writes a scene and the engine: the
engine reads it and builds the frame, and it chooses nothing on its own. If the description does not say something, it
is not in the picture.

The builder is `engine/js/scene.js` (`buildScene(desc, { palette, w, h })`). Two paths drive it:

    node tools/render_scene.mjs --scene projects/<name>/scene.json --out /downloads/x.png --size 1920x1080   # one still
    a project.json set of kind "scene" carries the same object into the film runtime (engine/js/main.js)      # timed shots

Worked examples, all three built from this one format with no library:
`projects/toysrus/scene.json` (shop interior, 3 figures), `projects/spacex/scene.json` (launch pad at dusk, 11 items,
5 lights), `projects/spacex/close_musk.json` (head-and-shoulders close shot).

## The one refusal

**Colour may only be a harvested palette role.** `"tone": "wood:2"` means role `wood`, colour 2 of 6, from
`config/style_tokens.json` `scene_palette`. A literal hex such as `"#884422"` throws. So does a role the palette does
not have, and an index past the end of the role. Style is locked at the engine; a scene chooses its subject, its place,
its light and its camera, not its look.

## Top level

| field | unit | default | meaning |
| --- | --- | --- | --- |
| `seed` | int | 7 | seeds the scatter inside racks and bins, so a scene re-renders identically |
| `ground` | object | 30 x 30, `floor:4` | the floor plane; see below |
| `walls` | array | none | wall segments; a room with no walls is a plain |
| `ceiling` | object | none | a plane overhead, and the panels in it are the light you can see |
| `items` | array | none | furniture and props; see below |
| `lights` | array | none | practicals and their fittings; see below |
| `figures` | array | none | people, in metres; see below |
| `camera` | object | `pos [0,1.4,5]`, `look [0,1.2,0]`, `fov 40` | `pos`, `look`, `fov` (degrees), optional `roll` (radians) |
| `ambient` | number | 1.55 | the hemisphere fill every scene starts with |
| `key` | number | 2.7 | warm directional key from front-top-left |
| `key_at` | `[x,y,z]` | `[-6,5,5]` | where the key comes from. The default throws shadows behind the objects; put it behind a shoulder, `[-3.2,3.4,-2.4]`, and they fall into frame |
| `shadow` | object | on | `{ on, mapSize, extent, bias, normalBias, radius }`: the key light's shadow map. `extent` is the half-width of the shadow camera in metres (14), `mapSize` 2048 |
| `dark` | bool | false | this beat is night or a dark interior: the grade drops the black floor to zero and framegate lets the frame go under the band, down to 0.06 mean |
| `mood` | string | none | `"night"` does the same as `dark: true`; a shot in a film can declare it too |
| `atmosphere` | object | none | secondary motion: a flickering light and dust in it; see Atmosphere |
| `letterbox` | 0..0.2 | 0.128 | bar height per side as a share of the frame; 0.128 leaves 2.39:1 inside a 16:9 render, 0 turns the bars off |
| `fill` | number | 1.95 | cool directional fill from front-top-right |
| `bounce` | number | 0.55 | warm bounce from below |
| `fog` | object | none | `{ tone, near, far }` in metres |
| `background` | role | none | a flat colour behind everything, for a sky or a void |
| `grade` | object | none | still path only: `{ lift, sat, warm, vig, ... }` |
| `ink_far` | metres | 20 | still path: how far the brush ink reaches |
| `ink_width` | px | 1.4 | still path: the ink line's width |
| `ink_strength` | 0..1 | 0.92 | still path: 0 turns the brush ink off and keeps the hull outlines |
| `text` | array | none | hand-lettered text drawn over the frame; see Text |

A scene lit to his band sits at mean luma 0.28 to 0.45. Go darker only when the beat is genuinely night or a
genuinely dark interior, and say so.

## ground

    "ground": { "w": 30, "d": 30, "y": 0, "tone": "floor:4",
                "walkway": { "w": 2.4, "d": 9, "at": [0, -1.5], "tone": "fabric:1" },
                "pattern": { "kind": "joints", "step": 0.9, "tone": "skirting:3", "width": 0.06 } }

`w`/`d` are metres and default to 30, `y` is the floor's height (default 0), `tone` is the floor colour. `walkway` is a
plane laid on top, `at` being `[x, z]`; it takes the ground's pattern at its own size, so a patterned floor still reads
where the camera is looking. `pattern.kind` is `joints`, `tiles` or `stripes`; `step` is metres between lines; `width` is
the line as a fraction of a tile. A ground with no pattern is one flat tone and will read as paper.

## walls

    { "from": [-3, -6], "to": [3, -6], "h": 2.6, "thick": 0.2, "tone": "wall:2", "skirt_tone": "skirting:3" }

`from`/`to` are `[x, z]`, so a wall is a segment. `h` is metres, `thick` metres (default 0.2). A skirting board is
always drawn where the wall meets the floor, 0.14 m tall, in `skirt_tone` (default `skirting:3`), because that line is
what makes a wall a room.

## ceiling

    { "w": 6, "d": 12, "y": 3.1, "at": [0, -2], "tone": "wall:1" }

`at` is `[x, z]` and defaults to `[0, 0]`.

## items

Every item has `at` `[x, y, z]`, an optional `rot` (radians about Y) and an optional `face` (same, for a prop that has
a front). A box item stands ON its `at` point; a cylinder, cone or lathe also declares its height, so its base sits there
and it rises from it. `shape` and `beam` place themselves differently and say so below.

| type | fields |
| --- | --- |
| `slab` | `w`, `h`, `d`, `tone`; a plain block, base at `at` |
| `cyl` | `rt` (top radius) or `r`, `rb` (bottom radius) or `r`, `h`, `tone`, `seg` (default 40) |
| `cone` | `r`, `h`, `tone`, `seg`; a taper to a near-point |
| `lathe` | `profile`: `[[radius, y], ...]` in metres from the base, `tone`, `seg`, `outline`; a body whose taper changes partway |
| `shape` | `points`: `[[x, y], ...]` in a unit square with y up, `w`, `h`, `d`, `tone`, `bands`, `outline`; a prop whose outline IS the object |
| `beam` | `from` `[x, y, z]`, `to` `[x, y, z]`, `w`, `h`, `tone`; a connector oriented between two points |
| `rack` | `len`, `dep`, `h`, `tone`, `board_tone`, `back_side`, `boards` `[y, ...]`, `goods` |
| `bin` | `w`, `d`, `h`, `tone`, `goods` |
| `sign` | `w`, `h`, `t`, `tone`, `ink`, `text`, `text_fill`, `underline`; a board with hand lettering painted on its face |
| `grid` | `cols`, `rows`, `step`, `item`, `tones`, `jitter`, `gap`, `seed`, `face`; one item repeated in a regular pattern - a wall of boxes, a shelf of jars, a grid of pages |
| `page` | `w`, `h`, `t`, `tone`, `photos`, `blocks`, `lines`, `text`, `px`; a flat sheet carrying print - a newspaper, a form, a letter, a page of a report |

A `sign` board's `at` is its bottom edge, like every other item. Its lettering is fitted, never clipped: the engine
measures the string in the brush alphabet at `text_fill * face height` (the face is 1024 px wide and `text_fill`, the
share of the board's height the caps ask for, defaults to 0.55), keeps 8% of the width clear at each side, and shrinks
the lettering until it fits. If that would take it below 34% of the asked size it refuses, naming the field and giving
both widths:

    text does not fit: "Cap'n McCain's" needs 4335.5px of ink at size 634.9 and a sign board 0.62x0.62 m
    (1024x1024 px face) allows 860.2px. The smallest lettering allowed is 215.9px, which still needs 1474.1px.
    Widen the box, shorten the string, or lower text_fill.

`tools/textfit.mjs` measures a string the same way from the command line, and framegate rule 6 re-measures every sign in
a description, so a clipped board fails the gate even on a frame that has already been drawn.

A grid places the same item `cols` x `rows` at `step: [x, y]` metres, starting at its `at`:

    { "type": "grid", "at": [-1.9, 0, -3.4], "cols": 5, "rows": 4, "step": [0.34, 0.3], "jitter": 0.12,
      "item": { "type": "slab", "w": 0.26, "h": 0.26, "d": 0.26 },
      "tones": ["paper:0", "paper:1", "wood:1"], "gap": 0.1 }

`item` is any item above and `tones` picks a palette role per cell, so the pattern is drawn rather than stamped;
`jitter` moves each cell by that share of the step, `gap` skips a share of the cells, `seed` fixes the scatter.

A page is a sheet seen on, and everything on it is placed in fractions of its own width and height:

    { "type": "page", "at": [0.35, 0.78, -2.6], "w": 0.30, "h": 0.40, "tone": "paper:0",
      "photos": [ { "x": 0.10, "y": 0.14, "w": 0.80, "h": 0.30, "tone": "wall:1" } ],
      "blocks": [ { "x": 0.10, "y": 0.05, "w": 0.62, "h": 0.028, "tone": "ink:0" },
                  { "x": 0.10, "y": 0.09, "w": 0.44, "h": 0.016, "tone": "ink:2" } ],
      "lines":  [ { "x": 0.10, "y": 0.50, "w": 0.80, "rows": 8, "gap": 0.024, "tone": "ink:3" } ],
      "text":   [ { "text": "THE DAILY", "x": 0.5, "y": 0.005, "size": 0.055, "align": "center" } ] }

`photos` are picture blocks, `blocks` solid bars (a headline, a caption, a rule), `lines` ruled rows of print with the
last row short like set type, and `text` is hand lettered in the brush alphabet - `y` is the top of the lettering, not
a baseline, and `align` is `left` (default), `center` or `right`. `px` is the texture's width, 1024 by default.

A page hung on a wall sits at the wall's line plus half its thickness: a wall is a box `thick` deep (0.2 m by default)
centred on the line, so its face is 0.1 m into the room and a sheet at the line itself is inside the wall and does not
render. `examples/page/` is a worked pair of sheets - a newspaper and a form on the same wall - and its README records
the measured frame.

## Surfaces: a large flat face with grain and a wash

A wall or a floor that is one flat tone reads as paper. `surface` gives it the smallest honest break that keeps the
cel law: a fine grain, and optionally a second tone washed across part of it with a soft edge.

    "ground": { "tone": "floor:3", "surface": { "grain": 0.14, "wash": { "tone": "floor:0", "from": 0.0, "to": 0.7, "opacity": 0.30 } } }
    "walls": [ { "from": [-4.5,-4], "to": [4.5,-4], "h": 3.2, "tone": "wall:0",
                 "surface": { "grain": 0.12, "wash": { "tone": "wall:2", "from": 0.0, "to": 0.62, "opacity": 0.45 } } } ]

`grain` is the strength of the paper noise (0 to about 0.2), `wash` blends a second palette role across the face from
`from` to `to` (fractions of its height) at `opacity`, with soft ends. It is a painted backdrop, not a gradient across
the form: the tone still steps, the ink still holds the shape.

## Per-act palette

A description may shift the whole harvested palette, so an act can be cold and the next warm without any description
naming a colour:

    "palette": { "shift": { "hue": 0.42, "sat": 0.9, "value": 0.96, "keep": ["skin", "ink"] } }

`hue` is a fraction of the colour wheel added to every role (0.5 takes orange to blue, 0.42 to teal), `sat` and
`value` are multipliers, and `keep` names the roles that do not move. The default is `["skin", "ink", "practical",
"window", "highlight"]`: a palette shift moves the room, not the people and not the light. A warm practical against a
cool room is the most reliable device in the reference, so the lamp stays warm while the walls turn - and the bloom
halo follows the lamp, because it takes its colour from the light. A description that really wants cold light passes
its own `keep` without those roles.

### A warm act must keep a cool side

Rotating the palette warm rotates the WALLS warm along with the light, and the device the whole look rests on - a warm
practical inside a cool room - goes with it. An act whose walls, floor and furniture are all warm is a lamp with nothing
to be warm against. Measured on two frames: the night room holds 64.8% of its visible surfaces cool, with the lit side at
R-B +50.6 against a shadow side at -21.2; an act with brown walls, an orange floor and a warm lamp holds 7.9% cool and
the shadow side is still warm at +10.0.

So a per-act palette keeps a cool counterpart. The rule for a description today:

- shifting the palette warm must not rotate the cool side warm. If the act has to be warm, the wall away from the key,
  the floor and the skirting stay on the cold side of neutral - they are what the light is warm against;
- an act that genuinely has no cool side says so on purpose rather than drifting into it.

`tools/palettecheck.py` measures it on a frame and fails one with no cool side:

    python3 tools/palettecheck.py --still frame.png              # needs >= 20% of visible surfaces cool
    python3 tools/palettecheck.py --still frame.png --allwarm    # an act that declares it has none on purpose

The engine half of the rule is designed and not yet written: a `shift.cool` list (default `wall`, `floor`, `skirting`)
whose roles rotate the other way when the act shifts warm, and a `shift.allWarm` flag for the deliberate case. It is
deliberately not in the engine tonight - it changes every frame, and the film is rendering.

## Props that stand on the floor

`at` is the **base** of a `slab`, `cyl`, `cone` and `sign`, not its centre. A table is therefore a top slab plus legs:
a single slab with its base at table height is a floating plank, because nothing connects it to the floor.

    { "type": "slab", "at": [0, 0.72, 0], "w": 1.2, "h": 0.06, "d": 0.7, "tone": "wood:1" },
    { "type": "slab", "at": [-0.52, 0, -0.28], "w": 0.06, "h": 0.72, "d": 0.06, "tone": "wood:0" },
    { "type": "slab", "at": [ 0.52, 0, -0.28], "w": 0.06, "h": 0.72, "d": 0.06, "tone": "wood:0" },
    { "type": "slab", "at": [-0.52, 0,  0.28], "w": 0.06, "h": 0.72, "d": 0.06, "tone": "wood:0" },
    { "type": "slab", "at": [ 0.52, 0,  0.28], "w": 0.06, "h": 0.72, "d": 0.06, "tone": "wood:0" }

A pedestal, a counter and a cabinet are the same idea with a solid body instead of four legs: the worked example's desk
is one body slab from the floor up and a thin top on it.

`goods` is `{ size, tones: [role, ...], step, deep, gap, jitter, count, shape: ["ball", "box-lie", ...] }`: `size` is
metres, `tones` are the only colours the goods may take (colour is legitimately large-area here), `step` the spacing
along the board, `deep` how many rows front to back, `gap` the chance of an empty slot, `jitter` the size variation.

`shape.bands` is `[{ "y0": 0.3, "y1": 0.52, "tone": "paper:0" }]` as fractions of the silhouette's height, each cut to
the silhouette's own width at that height so a band cannot stick out past the outline. `outline` is the ink hull's
thickness in metres.

A prop that the format cannot express is a missing field, not a workaround: say which field is missing rather than
standing a box in for it.

## lights

    { "at": [-1.0, 1.45, 1.25], "tone": "practical:1", "intensity": 6.5, "range": 10, "decay": 1.5,
      "panel": [0.6, 1.2], "panel_rot": [0, 3.14, 0], "glow": 2.4, "glow_opacity": 0.3 }

`at` is `[x, y, z]`. `panel` `[w, h]` draws the fitting itself as an emissive face you can see in frame, and
`panel_rot` `[x, y, z]` faces it any way. `glow` draws a glow of that radius at `at` for a light off frame. `intensity`
and `range` make a point light with `decay`; a `direction` (a vector, or `"target"` with a `target` `[x, y, z]`) makes it
directional instead. Every declared light is a practical: the room's base of light is `ambient`, `key`, `fill` and
`bounce` at the top level, so a beat that wants one dominant source lowers those and raises this one.

Shadows are on by default and only the key casts: one direction, the same one the rim comes from. Every solid form
casts, the ink hull does not (or the shadow would be a hull's width too big), and anything standing on the floor also
gets a soft contact pool at its foot, which is the thing that answers "what is this standing on" when the key's shadow
falls out of frame. An item opts out with `"contact": false`.

A night beat, in full:

    "dark": true, "mood": "night",
    "ambient": 0.10, "key": 0.07, "fill": 0.03, "bounce": 0.02,
    "lights": [ { "at": [-0.5, 1.26, -2.85], "tone": "practical:1", "intensity": 5.0, "range": 4.0, "decay": 2.1,
                  "glow": 0.4, "glow_opacity": 0.22 } ]

`examples/night-room` is exactly that and measures 44% of the picture under 0.05 at a 0.107 mean. The ambient is the
knob: with ambient at 2.77 against a key of 1.755 the key can only remove a third of the light, and no shadow reads.

## figures

    { "at": [0, 0, 0], "h": 1.82, "variant": 0, "front": true, "facing": "camera", "mouth": "flat",
      "look": [0, 0], "lean": 0, "tilt": 0, "armL": 0.1, "armR": 0.1, "armsFront": false, "walk": 0, "tint": 1,
      "light": { "x": -0.92, "y": -0.06, "tone": "practical:1", "dark": 0.74, "rim": 0.70, "split": 1.80 },
      "design": { "headR": 176, "browY": 0.19, "noBlush": true,
                  "face": { "sy": 1.34, "jaw": 0.55, "eyeX": 0.26, "eyeY": 0.0, "browY": 0.19, "browW": 0.050,
                            "eyeRx": 0.055, "eyeRy": 0.075, "mouthW": 1.3 },
                  "hair": { "style": "crop", "tone": "ink:3", "sweep": 0.55 },
                  "body": { "tone": "wall:1", "style": "shirt" },
                  "skin": "skin:2", "legs": "fabric:0" } }

`at` is `[x, y, z]`, `h` is the person's height **in metres**, and that is what sets their scale against the room.
`facing` is a yaw in radians or `"camera"`. `light.x`/`light.y` say which side of the figure the highlight falls on;
`dark` how far the far side falls, `rim` how hard the edge is, `split` how far the lit disc slides off the form (1 is a
crescent, about 1.8 splits the face in two). `tint` is how much room light reaches them.

`design` adjusts the cast construction rather than replacing it: `headR` (card pixels, default 205), `face.sy` (stretch
the head vertically, 1.0 is the house head), `face.jaw` (0 is an ellipse, about 0.55 gives a defined chin, 0.9 is a
box), `hair.style` (`short`, `crop`, `bob`, `bald`, `back`), `hair.sweep` (which way the hairline lifts),
`hair.tone`/`body.tone`/`skin`/`legs` (palette roles), `body.style` (`coin` and `logo` stand a disc or a shopfront sign
in for the torso; leave it out for a plain body), `noBlush`. A hat exists in the rig but is not reachable from a
description yet, so a scene that needs one is a scene with a missing field. Likeness in this style comes from silhouette and two or three recognisable things, not
from a portrait: a face at 110 px cannot carry one, and a close shot is the only place a face is big enough to try.

## Character: pose, face, motion

A figure is a card, drawn once per distinct state. The rig always had arms, hands, brows and a mouth; until now a
description could not reach them, so every figure came out armless. These are the documented fields.

    { "at": [0.6, 0, -2.3], "h": 1.75, "facing": "camera",
      "design": { "hair": { "style": "crop" }, "body": { "style": "shirt", "tone": "wall:1" }, "skin": "skin:2" },
      "pose": { "arms": "rest", "hand": "open", "prop": "mug", "sit": { "seat": 0.46 }, "front": false },
      "face": { "brows": "up", "browRaise": 0.2, "mouth": "smile" },
      "motion": { "keys": [ { "t": 0.0, "look": [0, 0], "brows": "up", "mouth": "flat" },
                            { "t": 1.2, "look": [0.7, -0.1], "brows": "neutral", "mouth": "smile", "arm": "rest" } ],
                  "blink": { "every": 2.2, "dur": 0.12 } } }

`pose.arms` is one of `down` (the default: a figure is never armless), `rest` (both forearms forward, hands on a
surface at waist height), `crossed`, `point` (one arm out), `raise` (one hand up) or `none`. `pose.hand` is `open`,
`grip` or `point`; `pose.prop` puts `mug`, `papers` or `drive` in the posed hand. `pose.sit` is `{ "seat": metres }`:
the hips go to the seat height and the legs run forward and down to the floor, so any seat height works. `pose.front`
draws the arms over the body instead of behind it.

`face.brows` is `neutral`, `up`, `worried` or `angry`, with `browRaise` a 0..1 extra lift. `face.mouth` is `flat`,
`smile`, `big`, `frown`, `open`, `shock` or `talk`.

`motion.keys` is a list of snapshots, each `{ "t": seconds, ...state }`, interpolated between with a smooth ease.
A key may set `look` (`[x, y]`, -1..1), `brows`, `mouth`, `arm` (a `pose.arms` value), `lean` (radians), `tilt`,
`dx`/`dy` (card pixels) or `browRaise`. Numbers interpolate; `brows`, `mouth` and `arm` switch at the key.
`motion.blink` is `{ "every": seconds, "dur": seconds }` and runs for as long as the figure is on screen.

Line weight follows the framing: the same figure is inked more lightly in a close shot than in a wide one, computed
from the head's size in output pixels (`Card.headPixels`), so a two-shot is not drawn with close-up weight.

## Atmosphere: secondary motion

    "atmosphere": { "flicker": { "light": 0, "amount": 0.16, "rate": 6.0 },
                    "dust": { "count": 46, "size": 0.018, "tone": "practical:2", "rise": 0.05,
                              "box": [-2.2, 0.3, -3.2, 2.4, 2.3, -1.2] } }

`flicker.light` is the index of a light in `lights` (0 is the first), `amount` how far its intensity swings and
`rate` how fast, in cycles per second. `dust` scatters `count` soft motes in `box` (`[x0, y0, z0, x1, y1, z1]`), each
rising at `rise` metres per second and wrapping at the top. Both are driven by the scene's own `update(t)`, so a
described scene animates in the film path with no extra code.

## Camera motion and speed (shot list)

A shot's `move` is a duration and a shape:

    "move": { "push": 0.10, "ease": "inOut" }        push in: zoom 1 + push over the shot
    "move": { "pull": 0.08, "ease": "out" }          pull out
    "move": { "pan": [0.3, 0.05, 0], "ease": "inOut" }
    "move": { "drift": [0.12, 0.02, 0], "ease": "inOut" }   slow lateral travel, the camera and the look together
    "move": { "whip": [0.9, 0, 0], "ease": "in" }    a fast travel that starts hard and settles

`ease` is `in`, `out` or `inOut` (the default) and decides where the move accelerates and where it settles. `push`
and `pull` are the same move with opposite signs and both are eased.

Speed as a field: `"step": 1` in `project.json` animates every frame, `2` animates on twos and `3` on threes. The
camera stays smooth and the figures and atmosphere step, which is how hand-drawn film moves.

## Cards, and the rule they cannot break

A card never sits on a face. The engine projects every figure's head box into the frame and the card's text box must
clear all of them: the text is moved up or down inside the frame to the first position that clears, and if no position
clears it the card refuses:

    card text cannot clear a face: the text box 222,354,1698,661 intersects a figure's head box and no position inside
    the frame clears it. Move the figure, shorten the line, or put the card on its own black bed.

A card with no set behind it is a black card and has nothing to avoid. `projects/letterbox-card` shows a card clearing
a figure, and the same project with a low camera shows the refusal.

## The lens (both paths)

    "dof": { "focus": 4.4, "aperture": 0.006, "maxblur": 0.01 }   per shot, or { "target": ["alice"] } to focus on a figure
    "bloom": [0.32, 0.4, 0.88]                                      project.json, strength / radius / threshold, or false
    "grain": 0.05                                                   project.json, or false; per shot with grade.grain

`dof.focus` is the distance in metres from the camera to the subject, `aperture` the lens opening (0.002 subtle,
0.02 very strong) and `maxblur` the clamp on the blur radius. `dof.target` names cast members and the engine focuses
on the middle of them. Bloom is on by default in both paths so a practical glows without washing out the lit faces, and `"bloom": false`
turns it off; grain is a fine noise that only bites in the mids and shadows. The still path carries the same bloom and
grain as the film, so an approved still is the picture the film delivers (measured on the night room: still 0.1864 mean
with 36.8% under 0.05, film 0.1662 with 40.9%).

## Cards

A typing card is lettered with the brush alphabet, not a font, laid out by measuring the ink width of each word and
revealed a character at a time against the voice. Cards are composed inside the letterbox bars: the overlay is mapped
into the content box, so a card never draws across a bar.

## Text

    "text": [ { "text": "2002", "at": [0.04, 0.10], "size": 0.055, "tone": "paper:0", "tilt": -0.04,
                "underline": true, "style": "brush" } ]

`at` is the top-left corner as a fraction of the frame, `size` the cap height as a fraction of frame height. Lettering
uses the film's brush alphabet, with a hand-drawn underline and a slight tilt. Text on a sign board is painted on the
board instead, through the `sign` item.

## Refusals you will meet

- a literal hex anywhere a colour goes;
- a palette role or index the palette does not have;
- an item `type` the builder cannot draw;
- a `shape` with points outside 0..1, or a `lathe` profile with a radius at or below zero;
- a figure with no `at` or no `h`;
- a film shot whose set is not declared in `project.json`.
