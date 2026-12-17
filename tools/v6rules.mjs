#!/usr/bin/env node
// v6rules.mjs : the rule gate. Resolves a topic spec through the engine composer and reports every rule it breaks.
//
//   node tools/v6rules.mjs --spec projects/v6demo/sheet_demo.json
//   node tools/v6rules.mjs --spec ... --selftest        # proves each rule can FAIL
//
// The rules are the ones the notes set: z-order and prop anchors, hair slots, source-bound light, distinct split
// panels, three depth bands, and documents whose stamps match their own year. The gate reads the RESOLVED scene
// graph, so it checks what will actually be drawn rather than what the spec intended.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const { resolveScene, resolvePanels, HAIR_SLOTS, RULES } =
  await import(path.join(ROOT, 'engine/js/v6/compose.js'));
const { HAIRLINES } = await import(path.join(ROOT, 'engine/js/v6/scene2d.js'));

const argv = process.argv.slice(2);
const flag = (n, d = null) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
const W = 1920, H = 1080;

// structural checks that the resolver cannot see on its own
function structural(R, where) {
  const V = [];
  for (const f of R.figures) {
    const style = f.design && f.design.hairStyle;
    if (!style) { V.push({ rule: 'hair-slot', detail: `${where} ${f.role}: no hair slot` }); continue; }
    if (!HAIR_SLOTS.includes(style)) { V.push({ rule: 'hair-slot', detail: `${where} ${f.role}: "${style}" is not a slot` }); continue; }
    const hl = HAIRLINES[style];
    // a skull-anchored hairline stops above the brow (the brow sits at 0.24 of the head half-height); anything that
    // reaches lower is a band across the forehead, which is the bug this rule exists to prevent
    if (hl && hl(0) < 0.30) V.push({ rule: 'hair-slot', detail: `${where} ${f.role}: hairline at the crown is ${hl(0).toFixed(2)}, below the brow-safe 0.30` });
  }
  for (const pr of R.props) {
    if (!pr.anchor) V.push({ rule: 'z-order', detail: `${where} prop "${pr.id}" has no anchor` });
    if (!['furniture_back', 'props'].includes(pr.band)) V.push({ rule: 'z-order', detail: `${where} prop "${pr.id}" is in band "${pr.band}", which is not a drawn prop band` });
  }
  for (const L of R.lights) {
    if (L.emitter) {
      const near = R.props.some((pr) => Math.abs((pr.x + pr.w * 0.78) - L.x) < R.W * 0.02 && Math.abs((pr.y + pr.h * 0.22) - L.y) < R.H * 0.02);
      if (!near) V.push({ rule: 'light-source', detail: `${where} ${L.type} light has no emitting object at its position` });
    }
  }
  return V;
}

export function checkFrame(frame) {
  const V = [];
  if (frame.primitive === 'split' || frame.panels) {
    const P = resolvePanels(frame, W, H);
    V.push(...P.violations);
    P.panels.forEach((p, i) => V.push(...p.violations, ...structural(p, `${frame.id} panel ${i + 1}:`)));
    return { id: frame.id, kind: 'split', resolved: P, violations: V };
  }
  const R = resolveScene(frame, W, H);
  V.push(...R.violations, ...structural(R, `${frame.id}:`));
  return { id: frame.id, kind: 'scene', resolved: R, violations: V };
}

export function checkSpec(spec) {
  const out = (spec.frames || spec.shots || []).map(checkFrame);
  return { frames: out, violations: out.flatMap((f) => f.violations.map((v) => ({ ...v, frame: f.id }))) };
}

// ------------------------------------------------------------------ selftest: each rule must be able to FAIL
function selftest() {
  const base = JSON.parse(fs.readFileSync(path.join(ROOT, 'projects/v6demo/sheet_demo.json'), 'utf8'));
  const clone = () => JSON.parse(JSON.stringify(base));
  const cases = [
    ['z-order', 'a hand prop anchored to a figure who is not in the scene', (s) => { s.frames[0].handProps[0].role = 'nobody'; }],
    ['z-order', 'a surface prop anchored to furniture that is not in the scene', (s) => { s.frames[0].surfaceProps[0].on = 'no_desk'; }],
    ['hair-slot', 'a hairstyle that is not a named slot', (s) => { s.frames[0].cast[0].design.hairStyle = 'headband'; }],
    ['light-source', 'a light anchored to an emitter that is not in the frame', (s) => { s.frames[1].lights[0].anchor = 'prop:not_here'; }],
    ['light-source', 'a lamp light with the lamp prop removed', (s) => { s.frames[1].surfaceProps = s.frames[1].surfaceProps.filter((p) => p.id !== 'deskLamp'); }],
    ['split-distinct', 'two panels with the same mood', (s) => { s.frames[2].panels[2].mood = s.frames[2].panels[0].mood; }],
    ['split-distinct', 'two panels with the same framing', (s) => { s.frames[2].panels[2].framing = s.frames[2].panels[0].framing; }],
    ['split-distinct', 'the same character in two panels', (s) => { s.frames[2].panels[2].cast[0].role = s.frames[2].panels[0].cast[0].role; }],
    ['depth-bands', 'an empty room with nothing at the back, nothing in the middle and nothing in front', (s) => {
      s.frames[0].view = { kind: 'none' }; s.frames[0].furniture = []; s.frames[0].cast = [];
      s.frames[0].surfaceProps = []; s.frames[0].handProps = []; s.frames[0].lights = [];
    }],
    ['document', 'a stamp whose year is not the card\'s year', (s) => { s.frames[3].docs[0].stamp = { text: 'BANKRUPT', year: '2012' }; }],
    ['document', 'a document with no body lines', (s) => { s.frames[3].docs[0].body = []; }],
  ];
  let pass = 0;
  for (const [rule, what, mutate] of cases) {
    const s = clone();
    mutate(s);
    const res = checkSpec(s);
    const hit = res.violations.some((v) => v.rule === rule);
    console.log(`${hit ? 'CAUGHT ' : 'MISSED '} ${rule.padEnd(15)} ${what}`);
    if (hit) pass++;
  }
  // and the unmodified spec must be clean, or the gate is crying wolf
  const clean = checkSpec(base);
  const cleanOK = clean.violations.length === 0;
  console.log(`${cleanOK ? 'CLEAN  ' : 'DIRTY  '} the fixture spec reports ${clean.violations.length} violation(s)`);
  for (const v of clean.violations) console.log(`         ${v.rule}: ${v.detail}`);
  console.log(`\nselftest: ${pass}/${cases.length} seeded violations caught, fixture ${cleanOK ? 'clean' : 'NOT clean'}`);
  process.exit(pass === cases.length && cleanOK ? 0 : 1);
}

// only run as a CLI: importing this file from the renderer must not print a report and exit
const RUN_AS_CLI = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (!RUN_AS_CLI) { /* imported for checkSpec */ }
else if (argv.includes('--selftest')) selftest();
else {
  const specPath = flag('--spec', path.join(ROOT, 'projects/v6demo/sheet_demo.json'));
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
  const res = checkSpec(spec);
  for (const f of res.frames) console.log(`${f.id.padEnd(16)} ${f.kind.padEnd(6)} ${f.violations.length} violation(s)`);
  for (const v of res.violations) console.log(`  ${v.rule.padEnd(15)} ${v.frame}: ${v.detail}`);
  console.log(`\n${res.violations.length === 0 ? 'PASS' : 'FAIL'}: ${res.violations.length} violation(s) across ${res.frames.length} frame(s)`);
  process.exit(res.violations.length === 0 ? 0 : 3);
}
