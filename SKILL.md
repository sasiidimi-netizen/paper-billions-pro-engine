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

## What the engine will refuse, on purpose

A hex colour, an unknown palette role, an unknown item type, a figure with no height, a shot whose set is not declared.
A refusal is the engine protecting the look. Read the message: it names the field.
