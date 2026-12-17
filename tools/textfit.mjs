#!/usr/bin/env node
// textfit.mjs : measure a string in the brush alphabet against a box, with the engine's own fitting law.
//
//   node tools/textfit.mjs --file entries.json      # [{"text","size","maxW","field"}, ...]
//   echo '[{"text":"Obama O'"'"'s","size":200,"maxW":1024}]' | node tools/textfit.mjs
//
// Prints one JSON object per entry: {ok, field, text, size, width, box, scale} on success, or {ok:false, error} when
// the string cannot fit even at the minimum lettering. framegate.py calls this, so the gate and the renderer agree by
// construction: there is one implementation of the fit and this is it.
import { readFileSync } from 'node:fs';
import { fitBrushText, brushTextWidth, TEXT_MIN_SCALE } from '../engine/js/overlay.js';

const i = process.argv.indexOf('--file');
const raw = i > 0 ? readFileSync(process.argv[i + 1], 'utf8') : readFileSync(0, 'utf8');
const entries = JSON.parse(raw);
const out = entries.map((e) => {
  try {
    const f = fitBrushText(e.text ?? '', e.size, e.maxW, { field: e.field });
    return { ok: true, field: e.field, text: e.text, size: +f.size.toFixed(2), width: +f.width.toFixed(1),
             box: +f.box.toFixed(1), scale: +f.scale.toFixed(4), min_scale: TEXT_MIN_SCALE };
  } catch (err) {
    return { ok: false, field: e.field, text: e.text, width: +brushTextWidth(e.text ?? '', e.size).toFixed(1),
             box: +(e.maxW * 0.84).toFixed(1), error: String(err.message || err) };
  }
});
console.log(JSON.stringify(out, null, 1));
process.exit(out.every((o) => o.ok) ? 0 : 1);
