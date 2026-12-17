# What a new set needs

A set is a place the film can cut to. This is the full list of what one has to provide before it can
carry a shot, written from the dairy sets and the port question, so the next set (a dock, a crane,
containers, water) is a known cost rather than an experiment.

## 1. The file and its contract

- One file in `engine/js/sets/<name>.js`, exporting `make<Name>(cfg = {}, ctx = {})`.
- It returns `{ scene, setFg, fgGroups, cards, update(st) }`. `cards` is what `placeCast` returned;
  `update(st)` receives `{ T, t, shot, cue, camera }` every frame.
- Register it in `engine/js/sets/index.js` in the `SETS` map, keyed by the set id the briefs use.
- `cfg.cast` carries the cast the project places in this set. A set that ignores it renders an empty
  room, which is the defect the cast builder exists to prevent: always call
  `placeCast(scene, ctx, cfg.cast ?? {})`.

## 2. The picture

- **Backdrop**: one painted canvas plane behind everything (`backdrop(scene, draw)` draws 2048x1152 and
  sizes the plane 32 x 18 at z -8). It must overfill the widest AND highest camera preset, or a preset
  shows the edge of the painting as a black band.
- **Horizon on y = 0**: the painted horizon sits at the same height as the 3D ground, so the ground plane
  and the painting meet without a seam or a dark strip.
- **Ground**: `groundPlane(scene, colour)`; props anchor on it. `box()` and `cyl()` take the BOTTOM of the
  object, and `cyl()` takes no rotation argument: a horizontal run or a wheel needs a wrapper group.
- **3D props**: 6-12 objects in front of the backdrop for parallax. Anything that reads as the subject of
  the beat (a crane, a stack of containers, water) belongs here, not only in the painting.
- **Foreground group**: `fgSet(scene, FG_<SET>)` plus a `FG_<SET>` export mapping each set id to its
  foreground group names, so a shot can name `fg` and the brief compiler can check it exists.

## 3. The camera

- Each set gets a camera in `pipeline/4_shot_briefs.py` `SETS`: `"cam": ([x,y,z], [x,y,z], fov)`.
- It gets the preset nudges (`wide`, `close`, `over_shoulder`, `low`, `top`) through `cam_for`, so the set
  cuts like the others instead of holding one framing.
- If the set belongs to a topic family, add it to that family in `TOPIC_FAMILIES` and to the family's
  nudge branch, and add the keyword rules in `KEYWORD_SETS` that route a beat's own words to it.

## 4. Motion

- Every set ships ambient motion: `ambient(scene)` gives backdrop drift, dust crossing the light and a
  breathing key lamp. A held shot without it reads as a still frame.
- Anything mechanical in the set (a crane, a winch, water) moves in `update(st)` on its own cycle.

## 5. People

- Cast stand where the set's camera can see them. The generated cast follow the positions of the set's own
  cast (`SETS[name]["cast"]`); a set with no cast of its own needs its slots written by hand and checked on
  a rendered frame.
- A set whose camera looks away from the ground (the city skyline) is listed in `NO_CAST_SETS`, because a
  person standing on the ground cannot be in frame there.

## 6. What must be checked before the set is used

1. `node tools/resolve_shots.mjs projects/<p>` resolves every shot.
2. `python3 tools/visual_qa.py projects/<p>` passes (topic family, no canned labels, no clipped text).
3. `node tools/propcheck.mjs projects/<p>` passes.
4. One still per set at 1280x720 and at 1920x1080, looked at: the frame reads as the place, the horizon is
   on the ground, no black band, no prop floating, cast composed inside the frame rather than cropped at
   the edge.
5. Every preset the director can pick for that set, rendered once at 1280x720: the backdrop covers all.
6. A film render at 720p on the runner.

## 7. Cost

The dairy sets took one session each including the frame passes: backdrop painting, 6-10 props, presets,
motion, cast slots and the checks above. A port set (dock, water, crane, container stacks, a ship's side, a
warehouse interior) is five sets' worth of that work if the topic has to move between quayside, yard, crane
cab and warehouse; one set if the film can stay on the quay.
