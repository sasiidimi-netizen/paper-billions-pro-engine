# The ink-weight probe

Two probe scenes for `tools/inkcheck.py`, the rule that has to fail on the current build before the ink split is written.

    node tools/render_scene.mjs --scene examples/ink-probe/lit.json --out examples/ink-probe/lit.png --size 1280x720
    python3 tools/inkcheck.py --still examples/ink-probe/lit.png --sil "145,360,h" --crease "640,327,v" --window 30

`lit.json` puts one slab against a bright wall so ink is unambiguous: a crease (top face meeting front face) and a
silhouette (slab against wall) are both on the same frame. `overlap.json` adds a second slab in front, so the edge
between the two slabs is an interior DEPTH BREAK - the class of edge the grid frame actually shows, where a jar meets a
shelf.

Measured on the current build, lit.png:

    silhouette  (145,360,h)  width 10 px  darkest 0.010  ink 0.69
    crease      (640,327,v)  width  5 px  darkest 0.003  ink 0.37
    ratio crease/silhouette: width 0.50 (limit 0.80)  ink 0.54 (limit 0.85)
    PASS

That PASS is the finding: a crease is already about half a silhouette, so "interior lighter than silhouette" measured on
a crease is a rule that passes on the build we are complaining about. The edge to measure is the overlap in
overlap.json, which is a depth break like a silhouette and is drawn at the same weight. The probes for that edge are not
pinned down yet - the tone choices in overlap.json leave the wall too dark for the threshold, so the scans find no ink
where the edge is. That is the next step, not a result.

Status, deliberately left here: `overlap.json` does not yet locate the edge it exists to measure - its tone choices
leave the wall dark enough that the ink threshold finds nothing where the interior edge is - so the rule is unproven in
the direction that matters. It is a half-built rule that says so, which is worth more than a finished one that pretends.
