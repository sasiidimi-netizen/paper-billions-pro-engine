// Writes out/timeline/shots.json: the shot briefs resolved to absolute times and frame ranges by the engine's own
// timeline.js. The checks (editcheck) read this, so they measure the cut the engine actually rendered.
import fs from 'node:fs';
import path from 'node:path';
import { buildShots } from '../engine/js/timeline.js';
const proj = path.resolve(process.argv[2] || '');
const P = JSON.parse(fs.readFileSync(path.join(proj, 'project.json'), 'utf8'));
const V = JSON.parse(fs.readFileSync(path.join(proj, 'out', 'timeline', 'voice.json'), 'utf8'));
const S = JSON.parse(fs.readFileSync(path.join(proj, 'shots.json'), 'utf8'));
const TL = buildShots(V, S, P.fps || 30);
const out = TL.shots.map((s) => ({ id: s.id, start: s.start, end: s.end, f0: s.f0, f1: s.f1, type: s.type || 'pic', set: s.set || null, move: s.move || {}, preset: s.preset || null, mood: s.mood || null }));
fs.writeFileSync(path.join(proj, 'out', 'timeline', 'shots.json'), JSON.stringify({ total: TL.total, shots: out }, null, 1));
console.log(`resolved ${out.length} shots, ${TL.total} frames (${TL.duration.toFixed(2)}s)`);
