# A dark interior, declared

`scene.json` is a night beat: `"dark": true, "mood": "night"`. The grade reads that declaration and drops the black
floor to zero (lift 0, flrMin 0), closes the vignette to 0.46 and hardens the S-curve to 0.62, so the frame can hold
real black instead of being lifted into the luma band.

Measured on `frame.png` (1280x720):

    bt709 mean 0.1053   bt601 0.1078   pixels under 0.05: 34.4%   p10 0.020  p50 0.084  p90 0.196

    python3 tools/framegate.py --still examples/night-room/frame.png --desc examples/night-room/scene.json
    -> PASS luma band (declared dark)

Remove the declaration from the description and the same frame fails:

    FAIL LUMA: frame.png is below the floor (bt709 0.1053); the band is 0.28-0.45 unless the description declares
    night or a dark interior

A declared-dark frame still has a floor of its own: under 0.06 mean the gate fails it as "a frame with no light in it",
so declaring night is not a way to ship a black rectangle.
