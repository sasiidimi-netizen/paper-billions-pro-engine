# One worked example

`scene.json` is a complete, correct scene description. `frame.png` is exactly what the engine renders from it:

    node tools/render_scene.mjs --scene examples/worked-example/scene.json --out examples/worked-example/frame.png --size 1280x720

Measured on the frame: mean luma 0.286, p10 0.190, p50 0.251, p90 0.450, saturation 0.653. Inside the band.

`worked-example.png` is the same thing as one sheet: the frame on the left, the description on the right with each
block annotated, so you can see which line put what in the picture.

What each block is doing, and why it is written this way:

- **ground** is 12 x 10 m with `pattern` joints every 1.0 m. Without a pattern a floor is one flat tone and reads as
  paper. The joints run in perspective, which is most of what tells the eye the room has depth.
- **walls** are segments, not a box: `from`/`to` are `[x, z]` pairs. Two walls is enough for a room, and the third and
  fourth would be behind the camera. A skirting board is drawn automatically where a wall meets the floor.
- **items** are all declared sizes in metres. The desk is a body slab plus a top slab, the lamp is three primitives
  (base, stem, shade) and the chair is three slabs. Nothing here is a "desk object": a prop is the primitives that
  make its silhouette, in the place it stands.
- **lights** are practicals: a lamp on the desk with a `glow` so you can see where the light is, a ceiling panel, and a
  window off frame right that throws without being visible. The room's base of light is `ambient`/`key`/`fill`, and the
  two practicals are the source the eye believes.
- **figures** are a height in metres and a place. `facing: "camera"` turns the body to the lens; `light.x` puts the
  highlight on one side and `dark`/`split` let the other side fall away instead of being rimmed evenly. This is a
  cast figure, not a portrait: at this size a face carries no likeness, and it is not asked to.
- **camera** is `pos`, `look` and `fov` in degrees. It stands at 1.5 m, a person's eye, and looks slightly down the room.
- **ink** at the end is the still path's brush ink: `ink_far` is how far it reaches in metres, `ink_strength` 0 turns it
  off and keeps the hull outlines.
