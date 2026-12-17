# Faces: what the reference has, what we have, and what is worth building

Read against the two reference frames (dinner dialogue strip, opening pair). No code written, no pixel changed.

## The finding first

Our rig is not an oval with two dots. `engine/js/chars.js` already draws a jawed head path, seven eye kinds (open, wide,
pin, side, half, closed, happy), arc brows with per-brow raise, six mouth shapes, blush discs, three hand shapes with
three or four stroke fingers, and props held in a grip. `litFill` already bakes a bright rim crescent on the key side, a
soft cool shadow crescent on the far side and a warm glow from the light. That is most of the reference's face.

What the film's frames show is that rig with its identifying features missing, and there is a mechanism for that:
`GLASS_MIN_HEAD_PX = 90` - below a 90 px projected head the lens and its glare are switched off entirely, because at that
size the ring and glare cover the eye. At the film's framing the head is under that, so the glasses vanish, and glasses
are the most identifying thing about both reference characters. The wide shot is losing features by threshold, not by
absence. That is the defect to fix before any new feature is designed.

## 1. Feature by feature, against the frames

| Feature | Reference | Ours | Kind |
| --- | --- | --- | --- |
| Head shape | wide cranium, cheekbone holds width, quick turn to a small chin | `headPath` with one `jaw` knob, no cheekbone break | drawn path (cheap) |
| Brow | short thick arc, angled, reads through the fringe | arc brows with raise and tilt | drawn, weight too light at size |
| Eye | a heavy upper lash line with a small pupil; closed eye is an upward arc | seven eye kinds, but no lash line | drawn (missing a stroke) |
| Mouth | dark opening, lower lip line, sometimes tongue, corner crease | six shapes and a scale, filled flat | drawn, needs interior layering |
| Cheek / blush | soft warm disc low on the cheek | blush discs | drawn (present) |
| Chin | a short crease where the jaw turns | none | drawn (missing) |
| Hair edge | smooth cap, swept fringe with notches, lighter band along the top | short / back / bald styles | drawn (needs shapes) |
| Form shading | rim on the key side, soft shadow crescent on the far side, bounce under the chin | `litFill` rim + blurred crescent + glow | baked into the card (present) |
| Glasses | thin double stroke, bridge, subtle glare | lens + glare, switched off under 90 px head | drawn, threshold is the bug |

## 2. Cost

Every item above is drawn into the card's canvas texture, baked once when the card is built. The only per-frame cost is
re-baking a card whose expression changed (brows, mouth, blink), which is one small canvas redraw and a texture upload:
a few milliseconds against a measured 1.4 s per frame at 1280x720. A shader term for the head shading would be per
frame, but the card is a painted plane and a baked crescent is both cheaper and more controllable. So cost is not the
constraint here; the shape alphabet and the degradation thresholds are.

## 3. Two sets, not one

Minimum for a face to read as a person at small framing, in order of what a viewer uses: (a) glasses that survive to
about 45 px head height, with the ring thickened and the glare dropped rather than the whole thing switched off; (b) an
upper lash line, which is what makes an eye read when the pupil is three pixels; (c) a mouth with a dark interior and a
lip line rather than a flat fill; (d) a chin crease; (e) a higher-contrast shadow crescent - the same geometry, less
blur. Those five are the whole difference between "oval with dots" and "a person", and none of them is new machinery.

Close range only, and not worth building for this film: fringe notches and the hair highlight band, the blush shape,
tongue and teeth, eye highlights, bounce light under the chin, brow hair strokes.

## 4. What I would refuse

- A per-frame 3D head with real lighting. It is a redesign, and it fights the flat cel law the whole look rests on.
- A third tone step on the face. The reference is two tones plus a rim; a third is exactly where a cel face starts
  looking painterly, and that is the one thing that has been refused all night.
- Silent level-of-detail. Feature switching by size is what we already do and it is the bug: it should be a declared,
  per-shot choice, and a gate should fail when a face loses its identifying features, rather than a constant quietly
  deleting them at 89 px.

## Two things the film's stills added, after this design was written

- **The cranium is boxy at the sides.** At 200 px the cheeks run out into a near-square edge instead of holding width
  and then turning in. The jaw was fixed; the cranium is the other half of that shape. Drawn path, cheap, next.
- **There is no nose at all.** The reference has a small one, and at a close framing its absence is part of why the face
  still reads a little like a mannequin. It is a missing stroke, not a missing system: two short strokes and a shadow
  under them, drawn once into the card. Listed here so it is not lost, not built tonight.
