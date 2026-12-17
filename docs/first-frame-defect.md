# The flat first frame (open, filed 2:11am, not fixed)

The 6am film opened on an unlit wall. This is the whole of what is known, so it can be a twenty-minute job in daylight
instead of a 2am one.

## The facts

1. The shot is a **picture shot**, not an overlay: `id "s0", start 0.0, set "s0", no type`, cam pos [0.15, 1.5, 0.75],
   look [-0.25, 1.5, -1.7], fov 34, `move drift 0.06`, `mood "warm_interior"`, `dark true`.
2. **Geometry is drawn.** Removing the shot's `dark` flag raised the same frame from 1.1/255 to 24.6/255: still a flat
   wall, only brighter. So the grade pass is running, and it is reading a frame that has no lighting in it.
3. **The lights are absent on the first frame only.** Every later shot renders correctly. Swapping another shot's scene
   description into s0 changed nothing, which is consistent with the description never being lit rather than never being
   built.

## Ruled out

- An overlay-only shot returning before the composer runs. That is a real defect and `tools/firstframecheck.mjs` covers
  it, but s0 is a picture shot, so it is not this.

## What did not reproduce

A two-shot probe on the night room (`projects/shot0-probe`) renders frame 0 correctly at 0.1182 mean luma in the film
path (`nopre=1`). So whatever this is, it depends on something about the film's set or project that the probe does not
have. That is the useful negative: it is not "the film path never lights the first frame", it is "this set does not light
the first frame".

## Hypotheses, in the order I would test them

1. **Shader programs compile on the first frame and the first frame is rendered before they are ready.** `nopre=1` skips
   the warm-up pass in main.js, so frame 0 is also the compile frame. A `renderer.compile(scene, camera)` after the sets
   are built, or one off-screen warm-up render before the first screenshot, would fix it. Test: log
   `renderer.info.programs.length` before and after frame 0; if it jumps on frame 0, this is it.
2. **The light rig for a described set is attached after the first render.** The ambient-fill block in main.js runs only
   for sets that are not `fromDescription`, so a described set depends entirely on its own description lights; if any
   path adds them lazily, frame 0 is unlit and frame 1 is not. Test: log the scene's light count at the top of
   `renderFrame` for frames 0 and 1.
3. **Something in `showCutout`, the ink pass or the dof pass re-parents or hides the lights on the first frame** and
   restores them on the next. Test: the same light-count log, inside `renderFrame` after those calls.

## The instrument

`node tools/firstframecheck.mjs --project <the film's project dir>` renders the first picture shot in the film path and
fails when the frame is flat or does not match the next frame of the same shot. Run it against the film's own project
first: it either reproduces immediately, which gives the daylight job a repro, or it passes, which means the defect
depends on render order across a whole session rather than on the shot, and hypothesis 1 moves to the front.

`first-frame-fix.patch` (sent, not applied) makes overlay-only frames deterministic. It is a real fix for a real class,
and it is not this defect.
