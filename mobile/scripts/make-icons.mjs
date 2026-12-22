// Draws the launcher icons and the splash mark from the crest in src/components/Crest.tsx (the shield and cross paths are read from that file,
// so the icon and the in-app mark never drift apart). No image library needed: the shapes are strokes and a rounded square, rasterised here
// with 4×4 supersampling and written as PNG with Node's zlib.
//
//   node scripts/make-icons.mjs        writes assets/icon.png, adaptive-icon.png, adaptive-icon-monochrome.png, splash-icon.png (1024×1024)
//
// The parish's own logo (web/img/logo.png) is only 256×256, too small for a store icon; when a 1024×1024 master exists it can replace these.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const crest = readFileSync(join(root, 'src/components/Crest.tsx'), 'utf8');
const pathOf = (name) => {
  const match = new RegExp(`export const ${name} = '([^']+)'`).exec(crest);
  if (!match) throw new Error(`${name} not found in Crest.tsx`);
  return match[1];
};

const SIZE = 1024;
const SS = 4; // samples per pixel side
const AMBER = [0xf5, 0xa6, 0x23];
const FRAME_BG = [0x1a, 0x17, 0x12];
const FRAME_BORDER = [0x3a, 0x2a, 0x0e];
const ICON_BG = [0x14, 0x12, 0x0e];

// ---- SVG path → polylines (M, L, H, V, C, Z, absolute and relative: all the crest uses) ----
function flatten(d) {
  const tokens = d.match(/[MLHVCZmlhvcz]|-?\d*\.?\d+(?:e-?\d+)?/g);
  const lines = [];
  let current = [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let cmd = '';
  let i = 0;
  const num = () => Number(tokens[i++]);
  while (i < tokens.length) {
    if (/[A-Za-z]/.test(tokens[i])) cmd = tokens[i++];
    const rel = cmd === cmd.toLowerCase();
    switch (cmd.toUpperCase()) {
      case 'M': {
        if (current.length > 1) lines.push(current);
        x = (rel ? x : 0) + num();
        y = (rel ? y : 0) + num();
        startX = x;
        startY = y;
        current = [[x, y]];
        cmd = rel ? 'l' : 'L';
        break;
      }
      case 'L':
        x = (rel ? x : 0) + num();
        y = (rel ? y : 0) + num();
        current.push([x, y]);
        break;
      case 'H':
        x = (rel ? x : 0) + num();
        current.push([x, y]);
        break;
      case 'V':
        y = (rel ? y : 0) + num();
        current.push([x, y]);
        break;
      case 'C': {
        const [x1, y1, x2, y2, ex, ey] = [num(), num(), num(), num(), num(), num()].map((v, k) => v + (rel ? (k % 2 === 0 ? x : y) : 0));
        for (let s = 1; s <= 24; s += 1) {
          const t = s / 24;
          const u = 1 - t;
          current.push([
            u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * ex,
            u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * ey,
          ]);
        }
        x = ex;
        y = ey;
        break;
      }
      case 'Z':
        current.push([startX, startY]);
        x = startX;
        y = startY;
        lines.push(current);
        current = [];
        break;
      default:
        throw new Error(`Unsupported path command ${cmd}`);
    }
  }
  if (current.length > 1) lines.push(current);
  return lines;
}

const segmentsOf = (lines) => lines.flatMap((line) => line.slice(1).map((p, k) => [line[k], p]));

function distanceToSegment(px, py, [[ax, ay], [bx, by]]) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  const cx = ax + t * dx - px;
  const cy = ay + t * dy - py;
  return Math.sqrt(cx * cx + cy * cy);
}

// Round joins and caps come for free: a stroke is every point within half the width of a segment.
const GLYPH = segmentsOf([...flatten(pathOf('SHIELD_PATH')), ...flatten(pathOf('CROSS_PATH'))]);
const HALF_STROKE = 1.9 / 2;
const inGlyph = (gx, gy) => GLYPH.some((seg) => distanceToSegment(gx, gy, seg) <= HALF_STROKE);

function inRoundedSquare(x, y, left, top, size, r) {
  if (x < left || y < top || x > left + size || y > top + size) return false;
  const cx = Math.min(Math.max(x, left + r), left + size - r);
  const cy = Math.min(Math.max(y, top + r), top + size - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

/**
 * Renders one image. `layer(x, y)` returns [r, g, b, a] (a 0..1) for a point in pixel space, painting from the back; the result is averaged
 * over SS×SS samples per pixel.
 */
function render(layer) {
  const rgba = Buffer.alloc(SIZE * SIZE * 4);
  for (let py = 0; py < SIZE; py += 1) {
    for (let px = 0; px < SIZE; px += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy += 1) {
        for (let sx = 0; sx < SS; sx += 1) {
          const [cr, cg, cb, ca] = layer(px + (sx + 0.5) / SS, py + (sy + 0.5) / SS);
          r += cr * ca;
          g += cg * ca;
          b += cb * ca;
          a += ca;
        }
      }
      const o = (py * SIZE + px) * 4;
      const n = SS * SS;
      rgba[o] = a ? Math.round(r / a) : 0;
      rgba[o + 1] = a ? Math.round(g / a) : 0;
      rgba[o + 2] = a ? Math.round(b / a) : 0;
      rgba[o + 3] = Math.round((a / n) * 255);
    }
  }
  return rgba;
}

/** The glyph drawn at `glyphSize` px, centred: a function from pixel space to "inside the glyph". */
function glyphAt(glyphSize) {
  const scale = glyphSize / 24;
  const offset = (SIZE - glyphSize) / 2;
  const box = { min: offset, max: offset + glyphSize };
  return (x, y) => x >= box.min && x <= box.max && y >= box.min && y <= box.max && inGlyph((x - offset) / scale, (y - offset) / scale);
}

// ---- PNG ----
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
function png(rgba, opaque) {
  const channels = opaque ? 3 : 4;
  const raw = Buffer.alloc(SIZE * (SIZE * channels + 1));
  for (let y = 0; y < SIZE; y += 1) {
    raw[y * (SIZE * channels + 1)] = 0;
    for (let x = 0; x < SIZE; x += 1) {
      const from = (y * SIZE + x) * 4;
      const to = y * (SIZE * channels + 1) + 1 + x * channels;
      for (let c = 0; c < channels; c += 1) raw[to + c] = rgba[from + c];
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(SIZE, 0);
  header.writeUInt32BE(SIZE, 4);
  header[8] = 8; // bit depth
  header[9] = opaque ? 2 : 6; // RGB or RGBA
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// ---- The four images ----
const assets = join(root, 'assets');
mkdirSync(assets, { recursive: true });
const NONE = [0, 0, 0, 0];

// iOS / store icon: opaque (Apple refuses transparency), the OS rounds the corners. Glyph at ~56 % of the canvas.
const iconGlyph = glyphAt(SIZE * 0.56);
writeFileSync(join(assets, 'icon.png'), png(render((x, y) => (iconGlyph(x, y) ? [...AMBER, 1] : [...ICON_BG, 1])), true));

// Android adaptive foreground: transparent, glyph inside the 66 % safe zone (the launcher masks to a circle or squircle).
const adaptiveGlyph = glyphAt(SIZE * 0.42);
writeFileSync(join(assets, 'adaptive-icon.png'), png(render((x, y) => (adaptiveGlyph(x, y) ? [...AMBER, 1] : NONE)), false));
// Android 13+ themed icon: one colour, the launcher tints it.
writeFileSync(join(assets, 'adaptive-icon-monochrome.png'), png(render((x, y) => (adaptiveGlyph(x, y) ? [255, 255, 255, 1] : NONE)), false));

// Splash: the framed crest as on the sign-in screen (rounded square, dark-amber border), on the transparent canvas the splash colour shows through.
const frame = SIZE * 0.86;
const frameLeft = (SIZE - frame) / 2;
const radius = frame * 0.27;
const border = Math.max(6, frame * 0.012);
const splashGlyph = glyphAt(frame * 0.5);
writeFileSync(
  join(assets, 'splash-icon.png'),
  png(
    render((x, y) => {
      if (!inRoundedSquare(x, y, frameLeft, frameLeft, frame, radius)) return NONE;
      if (splashGlyph(x, y)) return [...AMBER, 1];
      const inner = inRoundedSquare(x, y, frameLeft + border, frameLeft + border, frame - 2 * border, radius - border);
      return inner ? [...FRAME_BG, 1] : [...FRAME_BORDER, 1];
    }),
    false,
  ),
);

console.log('Wrote assets/icon.png, adaptive-icon.png, adaptive-icon-monochrome.png, splash-icon.png (1024×1024)');
