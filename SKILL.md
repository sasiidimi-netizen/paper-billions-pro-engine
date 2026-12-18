# The engine, for whoever writes the scenes

This engine draws a film from data. It is not a scene library and it has no sets: every room, prop, light and person in
a frame is declared by a scene description, and the engine builds it. What is locked at the engine is the **style**:
the harvested palette, the stroke weight, the brush ink pass, the cel shading, the lighting rules and the character
construction. What is yours is **everything the frame is about**: the place, what is in it, where the light comes from,
where the camera stands, who is in the shot.

`reference/scene-format.md` is the complete field reference: every field, its unit, its default and what throws.
Read it before writing a scene. The three worked examples are `projects/toysrus/scene.json`,
`projects/spacex/scene.json` and `projects/spacex/close_musk.json`.

## The six rules

1. **A scene is data.** If the description cannot say something, say which field is missing. Never stand a box in for a
   prop, never special-case a scene in code, and never add a "room" that the engine can look up by name.
2. **Colour is a palette role, never a hex.** `"tone": "wood:2"`. A literal colour throws, because a hand-picked colour
   is a style decision and style belongs to the engine. The one place a wide range of colour is legitimate is goods on a
   shelf: they take roles from `goods.tones`, several of them.
3. **Style is locked; the frame is not.** Choose the subject, the place, the light and the camera. Do not try to change
   the look: no new stroke weights, no gradients, no photoreal shading, no fonts (lettering uses the brush alphabet).
4. **A figure is cast, not drawn.** A person is a height in metres, a place, a facing, and a `design` that adjusts the
   cast construction. Likeness comes from silhouette and two or three recognisable things, and a face is only big enough
   to carry one in a close shot.
5. **Light like the reference: one dominant source.** A room's base of light is `ambient`/`key`/`fill`/`bounce`; a beat
   with a real source declares it as a practical with an intensity, a range and a falloff, and lets the far side of the
   frame go dark. Aim a scene at mean luma 0.28 to 0.45. Go darker only for a genuinely night beat, and say so.

6. **A word on a board is never clipped.** A board is a fixed width and the lettering is what flexes: the engine
   measures the string in the brush alphabet and shrinks it to sit inside the board with an 8% margin, down to 34% of
   the size asked for. Below that it refuses, with both widths and the string, the way a hex colour refuses. A board
   that clips a word is the same defect as a board that draws the wrong word, and a font is never the answer.

## The cut is a distribution, not an average

The reference's rhythm is in how its shot lengths spread, not in their mean. Measured on a whole film of
theirs (550 shots over 23:36): median 1.94 s, mean 2.58 s, 23.26 cuts a minute, **34.5% of shots under 1 s,
41.6% under 1.4 s, 31.6% over 3 s, longest 26.94 s.** Two fifths of their film is faster than this engine
can cut and a third is longer than it can hold, because `pipeline/4_shot_briefs.py` clamps every shot between
`MIN_KEEP_S = 1.4` and `MAX_SHOT_S = 3.0`. That clamp leaves 26.7% of the distribution reachable, and it is
why our films read flat: uniformly busy instead of fast, with no stillness for the fast cuts to be fast
against.

Draw each shot's length from the measured bands (34.5% 0-1 s, 16.5% 1-2 s, 28.9% 2-4 s, 16.7% 4-8 s, 3.3%
over 8 s) and take the nearest clause boundary to the drawn length. The draw is independent, not pooled: the
reference's short shots are spread through the film in runs of one and two - the chance of a short shot after
a short shot is 0.98 times its chance anywhere - so a scheduler that gathers them into "fast sections"
reproduces the counts and none of the feel.

Cut on the movement, never after it: their outgoing shot is still changing faster in its last 0.30 s (46/255)
than the cut itself changes the picture (24), and the incoming shot starts calmer (10.5). A shot that settles
before it is cut away from reads as a mistake, not a choice.

`docs/references/11-production-craft.md` has the tables, the instrument and everything it cannot measure.
`tools/craftcheck.py` measures a film against it before the render; `tools/craft_measure.py` measures any
finished film, ours or theirs.

## The look, as the engine now builds it

Flat cel fill with an 8 to 12 percent rim on the key side is still the law. On top of it the engine draws a shadow from
the key light, a contact pool under anything standing on the floor, a letterbox, an S-curve and a vignette. A beat that
is genuinely night, or a genuinely dark interior, declares it (`"dark": true` or `"mood": "night"`) and the grade drops
the black floor to zero so the frame can hold real black; everything else is graded into the 0.28-0.45 band.

The order of those two things is not a preference. The black point comes first, then the light on top of it: a warm
practical in a cool room is what makes a frame read as the reference, but a warm lamp in a bright room is just a lamp.
A dark frame with one warm source in it is the look; a bright frame with a warm source in it is a cartoon with a lamp.
The palette shift keeps `practical`, `window` and `highlight` out of the rotation for that reason - the room turns
cold, the light stays warm - and a description that wants cold light passes its own `keep` list.

A page's print is a texture `px` pixels wide, 1024 by default. A wide shot is fine at that; a push in magnifies the
print and it goes soft, so a page that a camera move ends on wants `px` at 2560. `projects/page-push/` is a three
second push on a masthead at the film's own settings and is the worked example.

## Running it

One still, at any size:

    node tools/render_scene.mjs --scene projects/<name>/scene.json --out /downloads/<name>.png --size 1920x1080

A film, from descriptions: a `project.json` declares each set as `{ "kind": "scene", "desc": <the scene object> }`, a
`shots.json` gives the cut (`start`, `set`, `cam`, `move`, `mood`), then

    node tools/render_chunks.mjs --project projects/<name> --out projects/<name>/out/frames --size 1920x1080 --fmt jpg
    python3 tools/encode.py projects/<name> --fps 24

`projects/bridge` is the smallest complete example: three shots, three descriptions, seven seconds, encoded with sound.

## A warm act keeps a cool side

A warm practical against a cool room is the reference's most reliable device, and it is a property of the whole frame,
not of the lamp. A palette shift rotates every role, so an act declared warm turns its walls warm with its light and the
contrast goes with it. Before a description ships an act, `tools/palettecheck.py --still <frame>` must pass: at least a
fifth of the visible surfaces cool, and the lit side warmer than the shadow side. An act with no cool side on purpose
passes with `--allwarm`, and that is a decision someone writes down, not a default.

## The extra design is not a fallback

A described figure cannot name a cast design. Every described figure starts from the generated extra (`bgPerson`) and a
`design` descriptor can only adjust it. So the extra is not a fallback - it is the design every film gets unless it does
something deliberate. Treating it as a fallback is exactly what produced a whole film of ovals with two dots at 200 px of
head, where every feature would have been plainly visible: nobody looked at the default because it was called a default.

It carries spectacles, a jaw that turns into a chin, a crop hairline with an open forehead, brows above the lens line and
a rest mouth with a dark interior. `tools/facecheck.mjs` fails the build if any of those stops surviving at the sizes a
film uses, and `--old` runs the same check against the design as it was, so the gate can be shown failing rather than
merely passing.

## A container that places children must lift them

A box, a cylinder and a cone are built CENTRED on their own origin. The top-level item loop lifts them by half their
height so they stand on their `at[]` point. Every other thing that places items has to apply the same lift, and this
has now cost two defects in one night: the grid placed children at the cell centre and sank a shelf of jars through its
shelf, and the page hung its sheet half a page below its own printed face. Both rendered without an error and both were
obvious the moment a frame was opened.

So: any new placement container - a grid, a rack, a stack, a shelf, a wall of frames - must apply the same lift as the
top-level loop, and a container that places children without it is a bug even when the code looks symmetrical. If the
container's cells are places, the child stands on the place; if the container's cells are centres, say so in the field's
documentation, because the two cannot both be true and nobody can tell by reading the call.

## What the engine will refuse, on purpose

A hex colour, an unknown palette role, an unknown item type, a figure with no height, a shot whose set is not declared.
A refusal is the engine protecting the look. Read the message: it names the field.
