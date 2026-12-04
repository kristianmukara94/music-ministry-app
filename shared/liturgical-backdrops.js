// The built-in liturgical backdrops: dark, quiet gradients that white text reads over. They are drawn as SVG, so they take a few kilobytes,
// need no download and stay sharp at any projector size. electron/media.js copies each into the library once, filed in its season folder.
// `key` and `file` are permanent: the library remembers by key which ones it has added, so a deleted backdrop is not brought back.
// `legacyName` is the name an earlier build gave the card; a card still carrying it takes the new name.

const WIDTH = 1920;
const HEIGHT = 1080;

/** A base gradient from top to bottom, a soft light high in the middle, a second faint light low to one side, and darkened edges. */
function svg({ top, bottom, glow, glowOpacity, accent }) {
  const radial = (id, cx, cy, r, color, opacity) =>
    `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}" gradientUnits="userSpaceOnUse">` +
    `<stop offset="0" stop-color="${color}" stop-opacity="${opacity}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`;
  const full = (fill) => `<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#${fill})"/>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">` +
    '<defs>' +
    `<linearGradient id="base" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>` +
    radial('glow', 960, 120, 1100, glow, glowOpacity) +
    radial('accent', 1500, 980, 900, accent, 0.22) +
    '<radialGradient id="edge" cx="960" cy="540" r="1150" gradientUnits="userSpaceOnUse">' +
    '<stop offset="0.55" stop-color="#000000" stop-opacity="0"/><stop offset="1" stop-color="#000000" stop-opacity="0.55"/></radialGradient>' +
    '</defs>' +
    full('base') +
    full('glow') +
    full('accent') +
    full('edge') +
    '</svg>'
  );
}

export const LITURGICAL_BACKDROPS = [
  {
    key: 'sanctuary-violet',
    name: 'Sanctuary Violet',
    legacyName: 'Sanctuary Violet.svg',
    folder: 'Advent',
    file: '5ac0d000-0000-4000-8000-000000000001.svg',
    svg: svg({ top: '#2a1245', bottom: '#0d0517', glow: '#8a5cc4', glowOpacity: 0.38, accent: '#6d2f7e' }),
  },
  {
    key: 'lenten-ash-violet',
    name: 'Lenten Ash & Violet',
    folder: 'Lent',
    file: '5ac0d000-0000-4000-8000-000000000006.svg',
    svg: svg({ top: '#332b38', bottom: '#0f0c11', glow: '#9a8c9e', glowOpacity: 0.3, accent: '#5b2a63' }),
  },
  {
    key: 'white-gold-glory',
    name: 'White & Gold Glory',
    legacyName: 'White and Gold Glory.svg',
    folder: 'Christmas & Easter',
    file: '5ac0d000-0000-4000-8000-000000000002.svg',
    svg: svg({ top: '#4a3a17', bottom: '#150f05', glow: '#fff1c2', glowOpacity: 0.42, accent: '#c99a2e' }),
  },
  {
    key: 'ordinary-green',
    name: 'Ordinary Time Green',
    legacyName: 'Ordinary Time Green.svg',
    folder: 'Ordinary Time',
    file: '5ac0d000-0000-4000-8000-000000000003.svg',
    svg: svg({ top: '#0f3a24', bottom: '#04120b', glow: '#4fae77', glowOpacity: 0.3, accent: '#8a9a3a' }),
  },
  {
    key: 'pentecost-red',
    name: 'Pentecost Red',
    legacyName: 'Pentecost Red.svg',
    folder: 'Feasts & Solemnities',
    file: '5ac0d000-0000-4000-8000-000000000004.svg',
    svg: svg({ top: '#4d0f12', bottom: '#170304', glow: '#e0523a', glowOpacity: 0.36, accent: '#d98a1f' }),
  },
  {
    key: 'marian-blue',
    name: 'Marian Blue',
    legacyName: 'Marian Blue.svg',
    folder: 'Feasts & Solemnities',
    file: '5ac0d000-0000-4000-8000-000000000005.svg',
    svg: svg({ top: '#112a5c', bottom: '#040a1a', glow: '#6f9ce8', glowOpacity: 0.34, accent: '#b9cbe8' }),
  },
];
