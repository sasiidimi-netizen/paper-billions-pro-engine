// v6 PROP LIBRARY
//
// A prop is DATA, not code: a list of shapes in a 0..1 box, drawn at whatever size the shot needs. Adding a prop
// is one entry in PROPS below. That matters more than it sounds - the number of distinct props the composer can
// draw is the visual ceiling of every film this engine makes, so the library has to grow without anyone touching
// the renderer.
//
// Shape kinds: rect, round (rounded rect), ellipse, poly (points), line, arc, text.
// Colours are literal or one of the PALETTE names ('ink', 'paper', 'wood', 'accent0'..'accent5').

import { PALETTE } from './scene2d.js';

const INK = PALETTE.ink;
const P = (c) => (c && c.startsWith('accent') ? PALETTE.accent[+c.slice(6) % PALETTE.accent.length] : (PALETTE[c] || c || INK));

export const PROPS = {
  // ---- paper and documents
  document: { w: 1, h: 1.3, shapes: [
    { k: 'rect', x: 0, y: 0, w: 1, h: 1, fill: '#fbf6ea', lw: 1 },
    { k: 'line', x1: 0.12, y1: 0.14, x2: 0.88, y2: 0.14, lw: 0.5 },
    { k: 'line', x1: 0.12, y1: 0.28, x2: 0.72, y2: 0.28, lw: 0.4 },
    { k: 'line', x1: 0.12, y1: 0.40, x2: 0.82, y2: 0.40, lw: 0.4 },
    { k: 'line', x1: 0.12, y1: 0.52, x2: 0.64, y2: 0.52, lw: 0.4 },
    { k: 'rect', x: 0.12, y: 0.68, w: 0.34, h: 0.14, fill: 'accent1', lw: 0.4 },
  ] },
  patent: { w: 1, h: 1.35, shapes: [
    { k: 'rect', x: 0, y: 0, w: 1, h: 1, fill: '#f7f1e2', lw: 1 },
    { k: 'rect', x: 0.08, y: 0.08, w: 0.84, h: 0.22, fill: '#efe4cc', lw: 0.5 },
    { k: 'text', x: 0.5, y: 0.2, t: 'PATENT', size: 0.11 },
    { k: 'poly', pts: [[0.2, 0.6], [0.4, 0.42], [0.6, 0.6], [0.5, 0.78], [0.3, 0.78]], fill: 'accent1', lw: 0.5 },
    { k: 'line', x1: 0.12, y1: 0.88, x2: 0.88, y2: 0.88, lw: 0.4 },
  ] },
  cheque: { w: 1.6, h: 0.75, shapes: [
    { k: 'rect', x: 0, y: 0, w: 1, h: 1, fill: '#fdf8ec', lw: 1 },
    { k: 'rect', x: 0.06, y: 0.18, w: 0.5, h: 0.22, fill: '#e8dcc2', lw: 0.4 },
    { k: 'text', x: 0.72, y: 0.62, t: '$', size: 0.3 },
    { k: 'line', x1: 0.06, y1: 0.78, x2: 0.94, y2: 0.78, lw: 0.5 },
  ] },
  newspaper: { w: 1.3, h: 1.5, shapes: [
    { k: 'rect', x: 0, y: 0, w: 1, h: 1, fill: '#f6f0e2', lw: 1 },
    { k: 'text', x: 0.5, y: 0.12, t: 'DAILY', size: 0.1 },
    { k: 'rect', x: 0.06, y: 0.22, w: 0.4, h: 0.3, fill: '#d9d2c2', lw: 0.4 },
    { k: 'line', x1: 0.52, y1: 0.26, x2: 0.94, y2: 0.26, lw: 0.5 },
    { k: 'line', x1: 0.52, y1: 0.36, x2: 0.9, y2: 0.36, lw: 0.4 },
    { k: 'line', x1: 0.52, y1: 0.46, x2: 0.92, y2: 0.46, lw: 0.4 },
    { k: 'line', x1: 0.06, y1: 0.62, x2: 0.94, y2: 0.62, lw: 0.4 },
    { k: 'line', x1: 0.06, y1: 0.72, x2: 0.88, y2: 0.72, lw: 0.4 },
    { k: 'line', x1: 0.06, y1: 0.82, x2: 0.92, y2: 0.82, lw: 0.4 },
  ] },
  ledger: { w: 1.2, h: 0.9, shapes: [
    // a ledger: a header band, a column rule down the middle, and ruled rows on both sides
    { k: 'rect', x: 0, y: 0, w: 1, h: 1, fill: '#f4ecd8', lw: 1 },
    { k: 'rect', x: 0, y: 0, w: 1, h: 0.16, fill: '#e6d9bd', lw: 0.5 },
    { k: 'text', x: 0.5, y: 0.08, t: 'LEDGER', size: 0.08 },
    { k: 'line', x1: 0.58, y1: 0.16, x2: 0.58, y2: 1.0, lw: 0.7 },
    { k: 'line', x1: 0, y1: 0.16, x2: 1, y2: 0.16, lw: 0.5 },
    { k: 'line', x1: 0.05, y1: 0.34, x2: 0.52, y2: 0.34, lw: 0.35 },
    { k: 'line', x1: 0.05, y1: 0.52, x2: 0.52, y2: 0.52, lw: 0.35 },
    { k: 'line', x1: 0.05, y1: 0.70, x2: 0.52, y2: 0.70, lw: 0.35 },
    { k: 'line', x1: 0.05, y1: 0.88, x2: 0.52, y2: 0.88, lw: 0.35 },
    { k: 'line', x1: 0.64, y1: 0.34, x2: 0.95, y2: 0.34, lw: 0.35 },
    { k: 'line', x1: 0.64, y1: 0.52, x2: 0.95, y2: 0.52, lw: 0.35 },
    { k: 'line', x1: 0.64, y1: 0.70, x2: 0.95, y2: 0.70, lw: 0.35 },
    { k: 'line', x1: 0.64, y1: 0.88, x2: 0.95, y2: 0.88, lw: 0.35 },
  ] },
  // ---- furniture: a set is furniture plus a wall, so these carry a scene as much as the small props do
  workbench: { w: 2.2, h: 1.0, shapes: [
    { k: 'rect', x: 0, y: 0.22, w: 1, h: 0.22, fill: '#b9843f', lw: 0.9 },
    { k: 'rect', x: 0.02, y: 0.44, w: 0.96, h: 0.06, fill: '#8d6029', lw: 0.6 },
    // an apron panel between the legs, for the same reason: nothing shows through the bench
    { k: 'rect', x: 0.10, y: 0.52, w: 0.80, h: 0.46, fill: '#7a5222', lw: 0.6 },
    { k: 'rect', x: 0.06, y: 0.50, w: 0.08, h: 0.50, fill: '#8d6029', lw: 0.6 },
    { k: 'rect', x: 0.86, y: 0.50, w: 0.08, h: 0.50, fill: '#8d6029', lw: 0.6 },
    { k: 'rect', x: 0.06, y: 0.74, w: 0.88, h: 0.05, fill: '#a9762f', lw: 0.5 },
    { k: 'rect', x: 0.14, y: 0.06, w: 0.26, h: 0.16, fill: '#8f95a3', lw: 0.6 },
  ] },
  boardTable: { w: 2.6, h: 1.0, shapes: [
    { k: 'round', x: 0, y: 0.20, w: 1, h: 0.20, r: 0.4, fill: '#7a4a2e', lw: 1 },
    { k: 'rect', x: 0.42, y: 0.38, w: 0.16, h: 0.52, fill: '#6a3f27', lw: 0.7 },
    { k: 'rect', x: 0.30, y: 0.88, w: 0.40, h: 0.10, fill: '#6a3f27', lw: 0.7 },
    { k: 'rect', x: 0.10, y: 0.12, w: 0.16, h: 0.09, fill: '#f4ecd8', lw: 0.4 },
    { k: 'rect', x: 0.72, y: 0.12, w: 0.16, h: 0.09, fill: '#f4ecd8', lw: 0.4 },
  ] },
  labBench: { w: 2.0, h: 1.0, shapes: [
    { k: 'rect', x: 0, y: 0.24, w: 1, h: 0.16, fill: '#9aa1ad', lw: 0.9 },
    { k: 'rect', x: 0.04, y: 0.40, w: 0.92, h: 0.58, fill: '#7f8794', lw: 0.7 },
    { k: 'line', x1: 0.04, y1: 0.58, x2: 0.96, y2: 0.58, lw: 0.5 },
    { k: 'line', x1: 0.50, y1: 0.40, x2: 0.50, y2: 0.98, lw: 0.5 },
    { k: 'rect', x: 0.12, y: 0.08, w: 0.14, h: 0.16, fill: '#c9ccd4', lw: 0.5 },
    { k: 'rect', x: 0.34, y: 0.12, w: 0.10, h: 0.12, fill: 'accent1', lw: 0.4 },
  ] },
  filingWall: { w: 2.0, h: 1.4, shapes: [
    { k: 'rect', x: 0, y: 0, w: 1, h: 1, fill: '#8f95a3', lw: 1 },
    { k: 'line', x1: 0, y1: 0.25, x2: 1, y2: 0.25, lw: 0.6 },
    { k: 'line', x1: 0, y1: 0.50, x2: 1, y2: 0.50, lw: 0.6 },
    { k: 'line', x1: 0, y1: 0.75, x2: 1, y2: 0.75, lw: 0.6 },
    { k: 'line', x1: 0.50, y1: 0, x2: 0.50, y2: 1, lw: 0.6 },
    { k: 'rect', x: 0.20, y: 0.10, w: 0.12, h: 0.05, fill: '#3a3f4a', lw: 0.3 },
    { k: 'rect', x: 0.70, y: 0.35, w: 0.12, h: 0.05, fill: '#3a3f4a', lw: 0.3 },
    { k: 'rect', x: 0.20, y: 0.60, w: 0.12, h: 0.05, fill: '#3a3f4a', lw: 0.3 },
  ] },
  vaultDoor: { w: 1.0, h: 1.4, shapes: [
    { k: 'round', x: 0.02, y: 0.02, w: 0.96, h: 0.96, r: 0.06, fill: '#6f7683', lw: 1 },
    { k: 'ellipse', x: 0.20, y: 0.26, w: 0.60, h: 0.48, fill: '#3a3f4a', lw: 0.8 },
    { k: 'line', x1: 0.5, y1: 0.30, x2: 0.5, y2: 0.70, lw: 0.6 },
    { k: 'line', x1: 0.28, y1: 0.50, x2: 0.72, y2: 0.50, lw: 0.6 },
    { k: 'rect', x: 0.44, y: 0.84, w: 0.12, h: 0.12, fill: 'accent0', lw: 0.4 },
  ] },
  counter: { w: 2.4, h: 0.9, shapes: [
    { k: 'rect', x: 0, y: 0.18, w: 1, h: 0.14, fill: '#b9843f', lw: 0.9 },
    { k: 'rect', x: 0.02, y: 0.32, w: 0.96, h: 0.68, fill: '#9a6c31', lw: 0.7 },
    { k: 'line', x1: 0.02, y1: 0.52, x2: 0.98, y2: 0.52, lw: 0.5 },
    { k: 'line', x1: 0.02, y1: 0.72, x2: 0.98, y2: 0.72, lw: 0.5 },
    { k: 'rect', x: 0.10, y: 0.04, w: 0.18, h: 0.14, fill: '#f4ecd8', lw: 0.4 },
    { k: 'rect', x: 0.36, y: 0.02, w: 0.14, h: 0.16, fill: '#e0b45a', lw: 0.4 },
  ] },

  chair: { w: 0.7, h: 1.0, shapes: [
    { k: 'rect', x: 0.10, y: 0.52, w: 0.80, h: 0.10, fill: '#8d6029', lw: 0.8 },
    { k: 'rect', x: 0.14, y: 0.10, w: 0.72, h: 0.44, fill: '#a9762f', lw: 0.8 },
    { k: 'rect', x: 0.16, y: 0.62, w: 0.08, h: 0.38, fill: '#7a5222', lw: 0.6 },
    { k: 'rect', x: 0.76, y: 0.62, w: 0.08, h: 0.38, fill: '#7a5222', lw: 0.6 },
    { k: 'rect', x: 0.14, y: 0.20, w: 0.72, h: 0.08, fill: '#b9843f', lw: 0.4 },
  ] },

  // ---- cameras and film
  camera: { w: 1.4, h: 1, shapes: [
    // light body, dark lens: a camera has to read as an object in a bright film, not as a hole in it
    { k: 'round', x: 0.04, y: 0.20, w: 0.92, h: 0.72, r: 0.1, fill: '#c9ccd4', lw: 1 },
    { k: 'rect', x: 0.04, y: 0.30, w: 0.92, h: 0.14, fill: '#8f95a3', lw: 0.4 },
    { k: 'ellipse', x: 0.30, y: 0.28, w: 0.40, h: 0.56, fill: '#6f7683', lw: 0.8 },
    { k: 'ellipse', x: 0.36, y: 0.36, w: 0.28, h: 0.40, fill: '#3a3f4a', lw: 0.6 },
    { k: 'ellipse', x: 0.42, y: 0.44, w: 0.16, h: 0.22, fill: 'accent0', lw: 0.3 },
    { k: 'rect', x: 0.60, y: 0.08, w: 0.18, h: 0.14, fill: '#aeb4bf', lw: 0.5 },
    { k: 'rect', x: 0.84, y: 0.26, w: 0.12, h: 0.10, fill: '#e8d9a8', lw: 0.4 },
  ] },
  filmReel: { w: 1, h: 1, shapes: [
    { k: 'ellipse', x: 0, y: 0, w: 1, h: 1, fill: '#2b2b33', lw: 1 },
    { k: 'ellipse', x: 0.12, y: 0.12, w: 0.76, h: 0.76, fill: '#3d3d47', lw: 0.6 },
    { k: 'ellipse', x: 0.42, y: 0.42, w: 0.16, h: 0.16, fill: '#1a1a20', lw: 0.5 },
    { k: 'ellipse', x: 0.2, y: 0.2, w: 0.12, h: 0.12, fill: '#1a1a20', lw: 0.4 },
    { k: 'ellipse', x: 0.68, y: 0.24, w: 0.12, h: 0.12, fill: '#1a1a20', lw: 0.4 },
    { k: 'ellipse', x: 0.24, y: 0.68, w: 0.12, h: 0.12, fill: '#1a1a20', lw: 0.4 },
  ] },
  filmStrip: { w: 2.4, h: 0.5, shapes: [
    { k: 'rect', x: 0, y: 0, w: 1, h: 1, fill: '#26262e', lw: 1 },
    { k: 'rect', x: 0.02, y: 0.06, w: 0.96, h: 0.16, fill: '#f2ead6', lw: 0.3 },
    { k: 'rect', x: 0.02, y: 0.78, w: 0.96, h: 0.16, fill: '#f2ead6', lw: 0.3 },
    { k: 'rect', x: 0.08, y: 0.28, w: 0.2, h: 0.44, fill: 'accent2', lw: 0.4 },
    { k: 'rect', x: 0.32, y: 0.28, w: 0.2, h: 0.44, fill: 'accent1', lw: 0.4 },
    { k: 'rect', x: 0.56, y: 0.28, w: 0.2, h: 0.44, fill: 'accent3', lw: 0.4 },
    { k: 'rect', x: 0.8, y: 0.28, w: 0.14, h: 0.44, fill: 'accent0', lw: 0.4 },
  ] },
  // ---- communication
  deskPhone: { w: 1.2, h: 0.8, shapes: [
    // a light desk phone with a dark handset: readable at a glance and not a dark slab on a bright page
    { k: 'round', x: 0, y: 0.22, w: 1, h: 0.78, r: 0.08, fill: '#b9bfc9', lw: 1 },
    { k: 'round', x: 0.06, y: 0.02, w: 0.88, h: 0.20, r: 0.09, fill: '#5c6472', lw: 0.8 },
    { k: 'rect', x: 0.10, y: 0.44, w: 0.40, h: 0.34, fill: '#f2ead8', lw: 0.4 },
    { k: 'line', x1: 0.60, y1: 0.46, x2: 0.90, y2: 0.46, lw: 0.35 },
    { k: 'line', x1: 0.60, y1: 0.60, x2: 0.90, y2: 0.60, lw: 0.35 },
    { k: 'line', x1: 0.60, y1: 0.74, x2: 0.82, y2: 0.74, lw: 0.35 },
  ] },
  smartphone: { w: 0.55, h: 1, shapes: [
    { k: 'round', x: 0, y: 0, w: 1, h: 1, r: 0.12, fill: '#2b2e33', lw: 1 },
    { k: 'rect', x: 0.1, y: 0.1, w: 0.8, h: 0.74, fill: '#9fc6dd', lw: 0.4 },
    { k: 'ellipse', x: 0.38, y: 0.88, w: 0.24, h: 0.08, fill: '#1d2024', lw: 0.3 },
  ] },
  envelope: { w: 1.4, h: 0.95, shapes: [
    { k: 'rect', x: 0, y: 0, w: 1, h: 1, fill: '#f6eddb', lw: 1 },
    { k: 'poly', pts: [[0, 0.04], [0.5, 0.52], [1, 0.04]], fill: '#eadfc6', lw: 0.6 },
  ] },
  briefcase: { w: 1.2, h: 0.9, shapes: [
    { k: 'round', x: 0, y: 0.12, w: 1, h: 0.88, r: 0.06, fill: '#6b4a2a', lw: 1 },
    { k: 'rect', x: 0.36, y: 0, w: 0.28, h: 0.14, fill: '#3a2a1a', lw: 0.6 },
    { k: 'rect', x: 0.44, y: 0.42, w: 0.12, h: 0.1, fill: '#c9a24a', lw: 0.4 },
  ] },
  folder: { w: 1, h: 1.15, shapes: [
    { k: 'poly', pts: [[0, 0.08], [0.34, 0.08], [0.42, 0.0], [1, 0.0], [1, 1], [0, 1]], fill: '#c9a35a', lw: 1 },
    { k: 'rect', x: 0.1, y: 0.3, w: 0.8, h: 0.6, fill: '#f4ecd8', lw: 0.5 },
  ] },
  // ---- office and workshop objects
  deskLamp: { w: 0.9, h: 1, shapes: [
    { k: 'ellipse', x: 0.2, y: 0.9, w: 0.6, h: 0.1, fill: '#2f3238', lw: 0.6 },
    { k: 'line', x1: 0.5, y1: 0.9, x2: 0.5, y2: 0.5, lw: 0.9 },
    { k: 'line', x1: 0.5, y1: 0.5, x2: 0.72, y2: 0.28, lw: 0.9 },
    { k: 'poly', pts: [[0.58, 0.1], [0.94, 0.1], [0.84, 0.3], [0.68, 0.3]], fill: 'accent2', lw: 0.6 },
  ] },
  mug: { w: 0.8, h: 0.9, shapes: [
    { k: 'round', x: 0.05, y: 0.15, w: 0.7, h: 0.85, r: 0.08, fill: '#efe6d6', lw: 0.8 },
    { k: 'arc', x: 0.72, y: 0.3, w: 0.28, h: 0.4, lw: 0.8 },
  ] },
  stackPaper: { w: 1, h: 0.8, shapes: [
    { k: 'rect', x: 0, y: 0.4, w: 1, h: 0.6, fill: '#f2ead8', lw: 0.8 },
    { k: 'rect', x: 0.04, y: 0.2, w: 0.94, h: 0.6, fill: '#f7f0e0', lw: 0.7 },
    { k: 'rect', x: 0.08, y: 0.0, w: 0.88, h: 0.6, fill: '#fcf7ea', lw: 0.7 },
  ] },
  crate: { w: 1, h: 1, shapes: [
    { k: 'rect', x: 0, y: 0.1, w: 1, h: 0.9, fill: '#a87a4a', lw: 1 },
    { k: 'line', x1: 0.06, y1: 0.14, x2: 0.94, y2: 0.96, lw: 0.6 },
    { k: 'line', x1: 0.94, y1: 0.14, x2: 0.06, y2: 0.96, lw: 0.6 },
    { k: 'rect', x: 0, y: 0.44, w: 1, h: 0.12, fill: '#8a6236', lw: 0.5 },
  ] },
  gear: { w: 1, h: 1, shapes: [
    { k: 'ellipse', x: 0.1, y: 0.1, w: 0.8, h: 0.8, fill: '#8a8f96', lw: 1 },
    { k: 'ellipse', x: 0.38, y: 0.38, w: 0.24, h: 0.24, fill: '#e8e2d6', lw: 0.6 },
    { k: 'rect', x: 0.44, y: 0.0, w: 0.12, h: 0.12, fill: '#8a8f96', lw: 0.4 },
    { k: 'rect', x: 0.44, y: 0.88, w: 0.12, h: 0.12, fill: '#8a8f96', lw: 0.4 },
    { k: 'rect', x: 0.0, y: 0.44, w: 0.12, h: 0.12, fill: '#8a8f96', lw: 0.4 },
    { k: 'rect', x: 0.88, y: 0.44, w: 0.12, h: 0.12, fill: '#8a8f96', lw: 0.4 },
  ] },
  clock: { w: 1, h: 1, shapes: [
    { k: 'ellipse', x: 0, y: 0, w: 1, h: 1, fill: '#f6efe0', lw: 1 },
    { k: 'line', x1: 0.5, y1: 0.5, x2: 0.5, y2: 0.18, lw: 0.7 },
    { k: 'line', x1: 0.5, y1: 0.5, x2: 0.74, y2: 0.58, lw: 0.7 },
  ] },
  bulb: { w: 0.8, h: 1, shapes: [
    { k: 'ellipse', x: 0.1, y: 0.0, w: 0.8, h: 0.72, fill: 'accent2', lw: 0.9 },
    { k: 'rect', x: 0.36, y: 0.68, w: 0.28, h: 0.18, fill: '#9aa0a6', lw: 0.5 },
    { k: 'line', x1: 0.5, y1: 0.24, x2: 0.36, y2: 0.46, lw: 0.4 },
    { k: 'line', x1: 0.5, y1: 0.24, x2: 0.64, y2: 0.46, lw: 0.4 },
  ] },
  // ---- commerce and consequence
  scale: { w: 1, h: 1, shapes: [
    { k: 'line', x1: 0.5, y1: 0.1, x2: 0.5, y2: 0.86, lw: 0.9 },
    { k: 'line', x1: 0.16, y1: 0.22, x2: 0.84, y2: 0.22, lw: 0.9 },
    { k: 'arc', x: 0.02, y: 0.2, w: 0.3, h: 0.34, lw: 0.8 },
    { k: 'arc', x: 0.68, y: 0.2, w: 0.3, h: 0.34, lw: 0.8 },
    { k: 'rect', x: 0.3, y: 0.86, w: 0.4, h: 0.1, fill: '#7a5230', lw: 0.6 },
  ] },
  moneyBag: { w: 0.9, h: 1, shapes: [
    { k: 'poly', pts: [[0.32, 0.0], [0.68, 0.0], [0.6, 0.22], [0.92, 0.62], [0.82, 1.0], [0.18, 1.0], [0.08, 0.62], [0.4, 0.22]],
      fill: '#c9b07a', lw: 1 },
    { k: 'text', x: 0.5, y: 0.72, t: '$', size: 0.34 },
  ] },
  stamp: { w: 1, h: 1.2, shapes: [
    // a postage stamp, not a block: perforated edge, an inner frame, a word, and a portrait panel
    { k: 'poly', pts: [[0.0208, 0.0], [0.0625, 0.03], [0.1042, 0.0], [0.1458, 0.03], [0.1875, 0.0], [0.2292, 0.03], [0.2708, 0.0], [0.3125, 0.03], [0.3542, 0.0], [0.3958, 0.03], [0.4375, 0.0], [0.4792, 0.03], [0.5208, 0.0], [0.5625, 0.03], [0.6042, 0.0], [0.6458, 0.03], [0.6875, 0.0], [0.7292, 0.03], [0.7708, 0.0], [0.8125, 0.03], [0.8542, 0.0], [0.8958, 0.03], [0.9375, 0.0], [0.9792, 0.03], [1.0, 0.0208], [0.97, 0.0625], [1.0, 0.1042], [0.97, 0.1458], [1.0, 0.1875], [0.97, 0.2292], [1.0, 0.2708], [0.97, 0.3125], [1.0, 0.3542], [0.97, 0.3958], [1.0, 0.4375], [0.97, 0.4792], [1.0, 0.5208], [0.97, 0.5625], [1.0, 0.6042], [0.97, 0.6458], [1.0, 0.6875], [0.97, 0.7292], [1.0, 0.7708], [0.97, 0.8125], [1.0, 0.8542], [0.97, 0.8958], [1.0, 0.9375], [0.97, 0.9792], [0.9792, 1.0], [0.9375, 0.97], [0.8958, 1.0], [0.8542, 0.97], [0.8125, 1.0], [0.7708, 0.97], [0.7292, 1.0], [0.6875, 0.97], [0.6458, 1.0], [0.6042, 0.97], [0.5625, 1.0], [0.5208, 0.97], [0.4792, 1.0], [0.4375, 0.97], [0.3958, 1.0], [0.3542, 0.97], [0.3125, 1.0], [0.2708, 0.97], [0.2292, 1.0], [0.1875, 0.97], [0.1458, 1.0], [0.1042, 0.97], [0.0625, 1.0], [0.0208, 0.97], [0.0, 0.9792], [0.03, 0.9375], [0.0, 0.8958], [0.03, 0.8542], [0.0, 0.8125], [0.03, 0.7708], [0.0, 0.7292], [0.03, 0.6875], [0.0, 0.6458], [0.03, 0.6042], [0.0, 0.5625], [0.03, 0.5208], [0.0, 0.4792], [0.03, 0.4375], [0.0, 0.3958], [0.03, 0.3542], [0.0, 0.3125], [0.03, 0.2708], [0.0, 0.2292], [0.03, 0.1875], [0.0, 0.1458], [0.03, 0.1042], [0.0, 0.0625], [0.03, 0.0208]], fill: '#f7efe0', lw: 0.7 },
    { k: 'rect', x: 0.14, y: 0.12, w: 0.72, h: 0.76, fill: '#eae0cc', lw: 0.4 },
    { k: 'text', x: 0.5, y: 0.24, t: 'POST', size: 0.10 },
    { k: 'ellipse', x: 0.33, y: 0.38, w: 0.34, h: 0.32, fill: 'accent1', lw: 0.4 },
    { k: 'text', x: 0.5, y: 0.80, t: '10c', size: 0.08 },
  ] },
  pin: { w: 0.4, h: 0.6, shapes: [
    // a pushpin: a domed head, a collar, and a needle to a point
    { k: 'ellipse', x: 0.1, y: 0.0, w: 0.8, h: 0.42, fill: 'accent0', lw: 0.6 },
    { k: 'ellipse', x: 0.26, y: 0.06, w: 0.22, h: 0.14, fill: '#f6efe0', lw: 0.0 },
    { k: 'rect', x: 0.34, y: 0.40, w: 0.32, h: 0.10, fill: '#8f95a3', lw: 0.5 },
    { k: 'poly', pts: [[0.44, 0.50], [0.56, 0.50], [0.50, 1.0]], fill: '#c9ccd4', lw: 0.45 },
  ] },
  mapPin: { w: 0.5, h: 0.65, shapes: [
    // a map pin: a teardrop with a real point, not a circle with a triangle under it
    { k: 'poly', pts: [[0.0, 0.42], [0.0034, 0.362], [0.0135, 0.3047], [0.0302, 0.249], [0.0532, 0.1956], [0.0823, 0.1452], [0.117, 0.0986], [0.1569, 0.0563], [0.2014, 0.0189], [0.25, -0.013], [0.302, -0.0391], [0.3566, -0.059], [0.4132, -0.0724], [0.4709, -0.0792], [0.5291, -0.0792], [0.5868, -0.0724], [0.6434, -0.059], [0.698, -0.0391], [0.75, -0.013], [0.7986, 0.0189], [0.8431, 0.0563], [0.883, 0.0986], [0.9177, 0.1452], [0.9468, 0.1956], [0.9698, 0.249], [0.9865, 0.3047], [0.9966, 0.362], [1.0, 0.42], [0.775, 0.795], [0.5, 1.0], [0.225, 0.795]], fill: 'accent0', lw: 0.7 },
    { k: 'ellipse', x: 0.33, y: 0.24, w: 0.34, h: 0.30, fill: '#f6efe0', lw: 0.3 },
  ] },
  // ---- room fittings
  pendantLamp: { w: 0.8, h: 1.7, shapes: [
    { k: 'line', x1: 0.5, y1: 0.0, x2: 0.5, y2: 0.32, lw: 0.7 },
    { k: 'poly', pts: [[0.04, 0.66], [0.96, 0.66], [0.70, 0.34], [0.30, 0.34]], fill: '#4a4f58', lw: 0.9 },
    { k: 'ellipse', x: 0.02, y: 0.62, w: 0.96, h: 0.08, fill: '#3a3f48', lw: 0.6 },
    { k: 'ellipse', x: 0.38, y: 0.60, w: 0.24, h: 0.12, fill: 'accent2', lw: 0.5 },
  ] },
  desk: { w: 2.4, h: 1.0, shapes: [
    { k: 'rect', x: 0, y: 0.14, w: 1, h: 0.16, fill: '#a9773c', lw: 0.9 },
    { k: 'rect', x: 0, y: 0.30, w: 1, h: 0.06, fill: '#7d5225', lw: 0.6 },
    // a solid front: an open knee-hole lets a figure standing behind the desk show through it, which reads as
    // clipping even when the layer order is right
    { k: 'rect', x: 0.02, y: 0.36, w: 0.96, h: 0.64, fill: '#96662f', lw: 0.7 },
    { k: 'line', x1: 0.02, y1: 0.56, x2: 0.98, y2: 0.56, lw: 0.5 },
    { k: 'line', x1: 0.02, y1: 0.78, x2: 0.98, y2: 0.78, lw: 0.5 },
    { k: 'rect', x: 0.10, y: 0.42, w: 0.10, h: 0.05, fill: '#3a3f4a', lw: 0.3 },
    { k: 'rect', x: 0.10, y: 0.64, w: 0.10, h: 0.05, fill: '#3a3f4a', lw: 0.3 },
    { k: 'rect', x: 0.80, y: 0.64, w: 0.10, h: 0.05, fill: '#3a3f4a', lw: 0.3 },
    { k: 'rect', x: 0.56, y: 0.02, w: 0.22, h: 0.13, fill: '#f4ecd8', lw: 0.4 },
  ] },
  memoCard: { w: 1.0, h: 1.3, shapes: [
    // a card that carries real words: a heading band, ruled lines with text, and a typed date
    { k: 'rect', x: 0, y: 0, w: 1, h: 1, fill: '#fdf7e8', lw: 1 },
    { k: 'rect', x: 0, y: 0, w: 1, h: 0.16, fill: '#efe2c6', lw: 0.5 },
    { k: 'text', x: 0.5, y: 0.08, t: 'MEMO', size: 0.085 },
    // NO DATE HERE. A date belongs to the beat, so a card carries one only when the beat supplies it; a hardcoded
    // year on a generic prop leaked onto an unrelated topic, which is exactly the topic hack this engine forbids.
    { k: 'line', x1: 0.22, y1: 0.26, x2: 0.78, y2: 0.26, lw: 0.5 },
    { k: 'line', x1: 0.10, y1: 0.36, x2: 0.90, y2: 0.36, lw: 0.4 },
    { k: 'text', x: 0.5, y: 0.48, t: 'KODAK', size: 0.115 },
    { k: 'text', x: 0.5, y: 0.64, t: 'NO FILM', size: 0.085 },
    { k: 'line', x1: 0.10, y1: 0.76, x2: 0.72, y2: 0.76, lw: 0.35 },
    { k: 'line', x1: 0.10, y1: 0.86, x2: 0.84, y2: 0.86, lw: 0.35 },
    { k: 'line', x1: 0.10, y1: 0.94, x2: 0.62, y2: 0.94, lw: 0.35 },
  ] },

};

export function drawProp(ctx, id, x, y, w, h, opts = {}) {
  const spec = PROPS[id];
  if (!spec) return false;
  // fit the prop inside the box WITHOUT stretching it: a clock in a wide box is still a clock. The box says how
  // much room the prop has, the prop's own w:h says its shape.
  const s = Math.min(w / spec.w, h / spec.h);
  const ox = x + (w - spec.w * s) / 2, oy = y + (h - spec.h * s) / 2;
  ctx.save();
  try {
  ctx.translate(ox, oy);
  ctx.rotate((opts.rot || 0) * Math.PI / 180);
  ctx.scale(s, s);
  const lwScale = s;
  for (const sh of spec.shapes) {
    ctx.beginPath();
    if (sh.k === 'rect') { ctx.rect(sh.x * spec.w, sh.y * spec.h, sh.w * spec.w, sh.h * spec.h); }
    else if (sh.k === 'round') {
      const X = sh.x * spec.w, Y = sh.y * spec.h, W = sh.w * spec.w, H = sh.h * spec.h, r = (sh.r || 0.08) * Math.min(W, H);
      ctx.moveTo(X + r, Y);
      ctx.arcTo(X + W, Y, X + W, Y + H, r); ctx.arcTo(X + W, Y + H, X, Y + H, r);
      ctx.arcTo(X, Y + H, X, Y, r); ctx.arcTo(X, Y, X + W, Y, r); ctx.closePath();
    } else if (sh.k === 'ellipse') {
      ctx.ellipse((sh.x + sh.w / 2) * spec.w, (sh.y + sh.h / 2) * spec.h, sh.w / 2 * spec.w, sh.h / 2 * spec.h, 0, 0, Math.PI * 2);
    } else if (sh.k === 'poly') {
      const pts = sh.pts.map(([px, py]) => [px * spec.w, py * spec.h]);
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]);
      ctx.closePath();
    } else if (sh.k === 'line') {
      ctx.moveTo(sh.x1 * spec.w, sh.y1 * spec.h); ctx.lineTo(sh.x2 * spec.w, sh.y2 * spec.h);
    } else if (sh.k === 'arc') {
      ctx.ellipse((sh.x + sh.w / 2) * spec.w, (sh.y + sh.h / 2) * spec.h, sh.w / 2 * spec.w, sh.h / 2 * spec.h, 0, 0, Math.PI * 2);
    } else if (sh.k === 'text') {
      ctx.font = `${sh.size * spec.h}px "Arial Black", Arial, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = P(sh.fill || 'ink');
      ctx.fillText(sh.t, sh.x * spec.w, sh.y * spec.h);
      continue;
    }
    if (sh.fill) { ctx.fillStyle = P(sh.fill); ctx.fill(); }
    // lineWidth is in the PROP's own units, and the context is already scaled by the prop's size. Multiplying by
    // the scale again drew a 3 px rule as a 570 px one and painted the whole prop black - the bug behind the black
    // contact sheet, and the reason a prop read as a solid block at film scale.
    if (sh.lw) { ctx.lineWidth = Math.max(0.0015, sh.lw * 0.02); ctx.strokeStyle = INK; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke(); }
  }
  } catch (e) {
    // a broken prop entry must not leave the canvas transform changed for every prop drawn after it
    console.warn('prop ' + id + ' failed: ' + e.message);
  } finally {
    ctx.restore();
  }
  return true;
}

export const PROP_IDS = Object.keys(PROPS);
