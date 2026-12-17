// v6 CHARACTER LIBRARY
//
// A character is a descriptor: skin, hair colour, hair shape, glasses, shirt colour, shirt style, build, hat. The
// library below is the whole space the composer can draw from, and `distinctBuilds()` counts it, because the
// number of distinct people the engine can put on screen is a visual ceiling in the same way the prop count is.
//
// Two rules are enforced here rather than gated afterwards:
//   - a hat is drawn only when a role names one (no default hard hat)
//   - a role resolves to a descriptor, and two roles in one shot are never allowed to resolve to the same one
import { PALETTE, BODY_TYPE_IDS, POSE_IDS, FACE_IDS } from './scene2d.js';

export const SKINS = PALETTE.skin;
export const HAIRS = PALETTE.hair;
export const HAIR_STYLES = ['short', 'bob', 'long', 'curly', 'ponytail', 'receding', 'bald', 'flat'];
export const SHIRTS = PALETTE.shirt;
export const SHIRT_STYLES = ['shirt', 'tie', 'suit'];
export const HATS = [null, null, null, 'cap', 'hardhat'];   // null weighted: most people wear no hat

// the era/role vocabulary that decides which hats and styles are even legal for a role
export const ROLE_RULES = {
  industrial: { hats: ['hardhat'], shirtStyles: ['shirt'], hairStyles: ['short', 'flat', 'receding', 'bald'] },
  office: { hats: [null, null, 'cap'], shirtStyles: ['shirt', 'tie', 'suit'], hairStyles: HAIR_STYLES },
  creative: { hats: [null, null, 'cap'], shirtStyles: ['shirt', 'tie'], hairStyles: HAIR_STYLES },
  public: { hats: [null, null, 'cap'], shirtStyles: ['shirt', 'tie', 'suit'], hairStyles: HAIR_STYLES },
};

function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const pick = (arr, n) => arr[n % arr.length];

// a descriptor for a role, stable for the same role name, and legal for the role's family
export function buildFor(roleName, family = 'office', avoid = []) {
  const rule = ROLE_RULES[family] || ROLE_RULES.office;
  let h = hash(roleName);
  for (let attempt = 0; attempt < 64; attempt++) {
    const d = {
      skin: pick(SKINS, h),
      hair: pick(HAIRS, h >>> 3),
      hairStyle: pick(rule.hairStyles, h >>> 7),
      glasses: ((h >>> 11) % 3) === 0,
      shirt: pick(SHIRTS, h >>> 13),
      shirtStyle: pick(rule.shirtStyles, h >>> 17),
      build: 0.92 + ((h >>> 19) % 5) * 0.04,
      silhouette: pick(BODY_TYPE_IDS, h >>> 21),
      face: pick(FACE_IDS, (h >>> 5) + (h >>> 17)),
      hat: pick(rule.hats, h >>> 23),
      hatColor: PALETTE.accent[(h >>> 27) % PALETTE.accent.length],
      moustache: ((h >>> 29) % 4) === 0,
    };
    const key = descriptorKey(d);
    if (!avoid.includes(key)) return { ...d, key };
    h = Math.imul(h + 2654435761, 2246822519) >>> 0;   // a different descriptor on the next attempt
  }
  return { ...buildFor(roleName + '#', family, avoid) };
}

/**
 * Poses for the cast of ONE shot. A pose is not identity - it is what a character is doing in this shot - so it
 * belongs to the shot, not to the descriptor. Picking it from the descriptor hash meant two characters could
 * land on the same stance by chance, which is the twin-clone defect coming back through a different door. This
 * hands out distinct poses for the characters in one shot, deterministically from the shot id, and wraps only
 * when there are more characters than poses.
 */
export function posesFor(castIds, shotId = '', available = POSE_IDS) {
  const out = {};
  let h = hash(String(shotId) + '|poses');
  const used = new Set();
  castIds.forEach((cid, i) => {
    let pose = available[(h >>> (i % 13)) % available.length];
    let guard = 0;
    while (used.has(pose) && guard++ < available.length) pose = available[(available.indexOf(pose) + 1) % available.length];
    used.add(pose);
    out[cid] = pose;
    h = Math.imul(h + 2654435761, 2246822519) >>> 0;
  });
  return out;
}

export function descriptorKey(d) {
  return [d.skin, d.hair, d.hairStyle, d.glasses ? 1 : 0, d.shirt, d.shirtStyle, d.build, d.silhouette, d.face, d.hat, d.hatColor].join('|');
}

// how many distinct builds the library can produce, counted rather than estimated
export function distinctBuilds() {
  let n = 0;
  for (const family of Object.keys(ROLE_RULES)) {
    const rule = ROLE_RULES[family];
    n += SKINS.length * HAIRS.length * rule.hairStyles.length * 2 * SHIRTS.length * rule.shirtStyles.length
       * 5 * BODY_TYPE_IDS.length * FACE_IDS.length * rule.hats.length;
  }
  return n;
}
