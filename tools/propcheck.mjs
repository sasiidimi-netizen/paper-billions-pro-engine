// PROPFIX CHECK: the assertions a frame cannot argue with, checked before a film is rendered.
//
// 1. A year prop never shows any value but its own. The engine draws a plain counter at its value from the
//    first frame (counterValue in engine/js/props2d.js); this check walks every frame of every year prop
//    through that same function and fails if any frame disagrees. It also refuses the data that made the
//    old roll possible: a plain prop whose `from` differs from its `to`.
// 2. A typing card is finished before its shot ends, so no card is cut off mid-word.
//
// usage: node tools/propcheck.mjs projects/amul
import { readFileSync } from 'node:fs';
import { counterValue } from '../engine/js/props2d.js';

const dir = process.argv[2] || 'projects/amul';
const doc = JSON.parse(readFileSync(`${dir}/shots.json`, 'utf8'));
const briefs = doc.briefs || doc.shots || [];
const fps = doc.fps || 30;
let tl = {};
try { for (const s of (JSON.parse(readFileSync(`${dir}/out/timeline/shots.json`, 'utf8')).shots || [])) tl[s.id] = s; } catch {}
const shotEnd = (b) => b.end ?? tl[b.id]?.end ?? (b.f1 != null ? b.f1 / fps : null);
let bad = 0, years = 0, cards = 0;

for (const b of briefs) {
  const end = shotEnd(b);
  for (const p of (b.props2d || [])) {
    if (p.kind !== 'counter' || !p.plain) continue;
    years++;
    const to = p.to ?? 0;
    if ((p.from ?? 0) !== to) { console.log(`FAIL ${b.id} ${p.id}: plain counter from ${p.from} to ${to} - a year may not count up`); bad++; }
    const f0 = Math.ceil((p.in ?? 0) * fps), f1 = Math.floor((p.out ?? end) * fps);
    const life = Math.max(0.08, ((p.out ?? end) - (p.in ?? 0)) * (p.anim ?? 0.35));
    const seen = [];
    for (let f = f0; f <= f1; f++) {
      const T = f / fps, u = Math.min(1, Math.max(0, (T - (p.in ?? 0)) / life));
      seen.push(Math.round(counterValue(p, u)));
    }
    const wrong = seen.filter((v) => v !== Math.round(to));
    if (wrong.length) { console.log(`FAIL ${b.id} ${p.id}: ${wrong.length} frames show a value other than ${to} (${[...new Set(wrong)].join(', ')})`); bad++; }
    console.log(`ok   ${b.id} ${p.id}  frames ${f0}-${f1} (${seen.length})  value ${to}  samples ${[...new Set(seen)].join('/')}  entrance ${seen.slice(0, 6).join(' ')}`);
  }
  if (b.type === 'card' && Array.isArray(b.segs) && b.segs.length) {
    cards++;
    const typed = Math.max(...b.segs.map((s) => s[2]));
    if (end == null) { console.log(`FAIL ${b.id}: no shot end to compare the typing against`); bad++; continue; }
    const life = end - (b.start ?? 0);
    const typedAt = typed - (b.start ?? 0);
    const held = end - typed;
    const typedFrac = life > 0 ? typedAt / life : 1, heldFrac = life > 0 ? held / life : 0;
    // being written before the cut is not the same as being readable: typing must be done inside the first
    // 45% of the card's own time, so the whole line holds, fully written, for the rest of it
    if (typedFrac > 0.45) { console.log(`FAIL ${b.id}: typing is still running at ${(typedFrac * 100).toFixed(0)}% of the card (limit 45%)`); bad++; }
    else if (heldFrac < 0.5) { console.log(`FAIL ${b.id}: card holds written for only ${(heldFrac * 100).toFixed(0)}% of its ${life.toFixed(2)}s`); bad++; }
    else console.log(`ok   ${b.id} card ${String(b.segs.map((s2) => s2[0]).join('').trim().length).padStart(2)} chars typed by ${(typedFrac * 100).toFixed(0)}% (${typedAt.toFixed(2)}s of ${life.toFixed(2)}s), held ${(heldFrac * 100).toFixed(0)}% (${held.toFixed(2)}s)`);
  }
}
// 3. No invented words. Every word a sign or plate carries comes from the script's own declared fields. A set
// module that draws a literal string, or that falls back to one when the film passes no label, is a dummy
// label waiting to reach a frame - the defect that costs a whole film.
import { readdirSync } from 'node:fs';
let sets = 0;
try {
  for (const f of readdirSync('engine/js/sets')) {
    if (!f.endsWith('.js')) continue;
    const src = readFileSync(`engine/js/sets/${f}`, 'utf8');
    const lines = src.split('\n');
    let inBlock = false;
    lines.forEach((ln, i) => {
      const t = ln.trim();
      if (inBlock) { if (t.includes('*/')) inBlock = false; return; }
      if (t.startsWith('/*')) { if (!t.includes('*/')) inBlock = true; return; }
      if (t.startsWith('//') || t.startsWith('*')) return;
      const lit = ln.match(/fillText\(\s*['"`]([^'"`]*)['"`]/);
      if (lit && /[A-Za-z]{2,}/.test(lit[1])) { console.log(`FAIL engine/js/sets/${f}:${i + 1} draws the literal word "${lit[1]}" the script never declared`); bad++; }
      if (/(?:label|title|sender|subject|caption|stamp|sticker|word|unit|side|cancelText|sentText|ticker|prefix)\s*\|\|\s*['"`][^'"`]+['"`]/.test(ln)) { console.log(`FAIL engine/js/sets/${f}:${i + 1} falls back to an invented label`); bad++; }
      const prop = ln.match(/(?:label|title|sender|subject|caption|stamp|sticker|word|unit|ticker|prefix|side|cancelText|sentText)\s*:\s*['"`]([^'"`]*)['"`]/);
      if (prop && /[A-Za-z]{2,}/.test(prop[1])) { console.log(`FAIL engine/js/sets/${f}:${i + 1} declares the default word "${prop[1]}" the script never passes`); bad++; }
    });
    sets++;
  }
} catch (e) { console.log(`FAIL cannot read engine/js/sets: ${e.message}`); bad++; }

console.log(bad ? `FAIL: ${bad} prop problem(s)` : `PASS: ${years} year prop(s) hold one value on every frame, ${cards} card(s) finish typing before their shot ends, ${sets} set module(s) draw no invented word`);
process.exit(bad ? 1 : 0);
