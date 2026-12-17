# The last frames the v5 set library drew, measured before the sets are deleted

94 frames of radiumfilm (frames 0-93, the opening city wide) rendered with the engine after the brightness and
lighting work (commit bcef18f). They are the only evidence of what the template sets produced.

Measured with the same luma code the gates use:

- frames: 94
- mean luma: average 0.226, min 0.217, max 0.230
- pixels under 0.08: average 1.1%, worst frame 1.2%

The blacks are clean - 1.1% under 0.08 against his 25% ceiling - but 0.226 is BELOW his 0.28-0.45 band, so the light
work is not finished for this set. A single frame from a different set (frame 200) measured 0.334, which is what I
reported earlier as the film's level; that number was one frame, not the film, and this is the honest one.

The frames themselves are deleted with the sets. This file stays as the reference the deleted sets produced, so a
future generated scene can be compared against it.
