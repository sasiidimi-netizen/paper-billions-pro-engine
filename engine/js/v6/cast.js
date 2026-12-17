// v6 CAST: who a role is, as data
//
// A role is a row: an age band, a hair slot, a build and clothes. The descriptor is derived from that row, so casting
// is a table edit and never a code change. The DEFAULT is a young adult with a full head of hair: an unknown role
// inheriting a middle-aged head (which is what happened when the descriptor builder hashed a role name) is the bug
// this file exists to remove.

const AGE = {
  young: { hair: ['short', 'curly', 'bob', 'ponytail'], build: 0.96, silhouette: 'straight' },
  mid:   { hair: ['flat', 'short', 'long'], build: 1.00, silhouette: 'broad' },
  old:   { hair: ['receding', 'bald', 'flat'], build: 1.00, silhouette: 'broad' },
};

export const CAST_TABLE = {
  // role           age     hair      clothes
  engineer:   { age: 'young', hair: 'short',    shirt: '#6f8f74', shirtStyle: 'shirt', face: 'oval', expression: 'smile' },
  engineer2:  { age: 'young', hair: 'curly',    shirt: '#8a5a3a', shirtStyle: 'shirt', face: 'round', expression: 'flat', skin: '#c88a58' },
  boss:       { age: 'mid',   hair: 'flat',     shirt: '#3f4b5c', shirtStyle: 'tie',   face: 'square', expression: 'worried', glasses: true, skin: '#c98f63' },
  boss2:      { age: 'mid',   hair: 'short',    shirt: '#5a5a6a', shirtStyle: 'tie',   face: 'long', expression: 'flat', glasses: true, skin: '#e0ab7d' },
  boss3:      { age: 'old',   hair: 'receding', shirt: '#4a4a58', shirtStyle: 'tie',   face: 'square', expression: 'worried', glasses: true, skin: '#a86a3c' },
  narrator:   { age: 'young', hair: 'short',    shirt: '#6f8f74', shirtStyle: 'shirt', face: 'oval', expression: 'smile' },
  buyer:      { age: 'young', hair: 'bob',      shirt: '#7a4a62', shirtStyle: 'blouse', face: 'long', expression: 'flat', skin: '#dda878', silhouette: 'slim' },
  printer:    { age: 'old',   hair: 'receding', shirt: '#8a5a3a', shirtStyle: 'shirt', face: 'round', expression: 'flat', skin: '#dda878' },
  clerk:      { age: 'mid',   hair: 'flat',     shirt: '#5a7a52', shirtStyle: 'shirt', face: 'oval', expression: 'flat' },
  banker:     { age: 'mid',   hair: 'short',    shirt: '#2f3a48', shirtStyle: 'tie',   face: 'square', expression: 'flat', glasses: true },
};

const SKINS = ['#f0c9a4', '#e0ab7d', '#c88a58', '#a86a3c'];
const HAIRS = ['#241c16', '#4a3524', '#6d4a2a', '#2a2a2e'];

/** The descriptor for a role. An unknown role gets the young-adult default, never a receding hairline. */
export function descriptorFor(role, avoid = [], seed = 0) {
  const row = CAST_TABLE[role] || { age: 'young', hair: 'short', shirt: '#4a6f96', shirtStyle: 'shirt', face: 'oval', expression: 'smile' };
  const age = AGE[row.age] || AGE.young;
  let hair = row.hair || age.hair[0];
  if (!age.hair.includes(hair)) hair = age.hair[0];
  // two roles in one film must not share a look: rotate the hair slot and the clothes until the key is unused
  const keyOf = (h) => `${h}|${row.shirt}|${row.face}|${row.glasses ? 'g' : 'n'}`;
  for (let i = 0; i < age.hair.length && avoid.includes(keyOf(hair)); i++) hair = age.hair[(age.hair.indexOf(hair) + 1) % age.hair.length];
  const design = {
    skin: row.skin || SKINS[seed % SKINS.length],
    hair: HAIRS[seed % HAIRS.length],
    hairStyle: hair,
    glasses: !!row.glasses,
    shirt: row.shirt,
    shirtStyle: row.shirtStyle || 'shirt',
    build: age.build,
    silhouette: row.silhouette || age.silhouette,
    face: row.face || 'oval',
    expression: row.expression || 'flat',
    hat: null,
    moustache: false,
    key: keyOf(hair),
  };
  return design;
}
