---
id: v5-build-output-record
type: fact
aliases: [v5 build output, what the v5 films did]
---
# What the v5 build output contained, before it was deleted

On 17 Dec 2026 the set templates were deleted and the pipeline stopped being able to cut a film. The build
output under `projects/*/out/` was a render of that deleted system, so it was removed rather than left as a fossil
that greps as if a set still existed. This file is the record of what those films actually did, measured from
their own `timeline.json` and `mix_report.json` before deletion. The renders, frames, chunks and audio are gone.

| project | picture shots | film length | mix length | sfx cues | duck / pause |
|---|---|---|---|---|---|
| amul | 20 | 40.43s | -- | -- | -- / -- |
| barings | 33 | 67.68s | 68.08s | 129 | -22.0 / -14.0 |
| camcal | 16 | 38.35s | -- | -- | -- / -- |
| container | 23 | 52.30s | 52.52s | 63 | -22.0 / -14.0 |
| netflix | 18 | 38.12s | 38.34s | 52 | -22.0 / -14.0 |
| p84 | -- | -- | -- | -- | -- / -- |
| p89 | -- | -- | -- | -- | -- / -- |
| p94 | -- | -- | -- | -- | -- / -- |
| pageindustries | -- | -- | -- | -- | -- / -- |
| probe80 | -- | -- | -- | -- | -- / -- |
| radium | 53 | 122.46s | -- | -- | -- / -- |
| radiumcut | 28 | 66.61s | -- | -- | -- / -- |
| radiumfilm | 17 | 42.67s | 42.79s | 67 | -22.0 / -14.0 |
| southsea | 19 | 44.55s | 44.81s | 62 | -22.0 / -14.0 |
| starlink | 18 | 42.07s | -- | -- | -- / -- |
| toysrus | -- | -- | -- | -- | -- / -- |

Film files that existed (deleted): barings/out/film.mp4, barings/out/video.mp4, radiumfilm/out/film.mp4, radiumfilm/out/video.mp4, southsea/out/film.mp4, southsea/out/video.mp4.

## What was kept instead of the output

- `docs/v5_set_frames_measured.md` - the 94-frame luma measurement (mean 0.226, 1.1% under 0.08). That is a
  measurement of the old rooms, and it is the number that proved the fog was the cause, not the grade.
- `config/style_tokens.json` - the palette harvested from 1,302 literals in the deleted set code.
- `config/scene_rules.json` - the framings, occlusion rules, light rig, grade and targets harvested from the
  same code before it was deleted.

Nothing else in `out/` was source of truth: the frames, chunks, section stills, wavs and mp4s were outputs of
rooms that no longer exist.
