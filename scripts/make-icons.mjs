// Generates app/icons/*.png and icon.svg without dependencies (spec §2.4).
// A hand-rolled PNG encoder (zlib.deflateSync) draws a white house on teal #0f766e.
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'app', 'icons');
const TEAL = [0x0f, 0x76, 0x6e];
const WHITE = [0xff, 0xff, 0xff];

// Glyph in unit coordinates (0..1), painted in order.
const GLYPH = [
  { color: WHITE, poly: [[0.66, 0.25], [0.75, 0.25], [0.75, 0.42], [0.66, 0.42]] }, // chimney
  { color: WHITE, poly: [[0.5, 0.18], [0.86, 0.5], [0.14, 0.5]] }, // roof
  { color: WHITE, poly: [[0.25, 0.46], [0.75, 0.46], [0.75, 0.8], [0.25, 0.8]] }, // body
  { color: TEAL, poly: [[0.44, 0.6], [0.56, 0.6], [0.56, 0.8], [0.44, 0.8]] }, // door
  { color: TEAL, poly: [[0.31, 0.56], [0.39, 0.56], [0.39, 0.64], [0.31, 0.64]] }, // window
];

function inPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inRoundedSquare(x, y, r) {
  const cx = Math.min(Math.max(x, r), 1 - r);
  const cy = Math.min(Math.max(y, r), 1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

/** Returns RGBA pixels. scale shrinks the glyph around the centre (maskable safe zone). */
function draw(size, { radius = 0, scale = 1 } = {}) {
  const S = 4; // supersampling per axis
  const px = Buffer.alloc(size * size * 4);
  const polys = GLYPH.map((g) => ({
    color: g.color,
    poly: g.poly.map(([x, y]) => [0.5 + (x - 0.5) * scale, 0.5 + (y - 0.5) * scale]),
  }));
  for (let py = 0; py < size; py++) {
    for (let pxl = 0; pxl < size; pxl++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          const x = (pxl + (sx + 0.5) / S) / size;
          const y = (py + (sy + 0.5) / S) / size;
          if (radius > 0 && !inRoundedSquare(x, y, radius)) continue;
          let c = TEAL;
          for (const p of polys) if (inPoly(x, y, p.poly)) c = p.color;
          r += c[0]; g += c[1]; b += c[2]; a += 255;
        }
      }
      const n = S * S;
      const i = (py * size + pxl) * 4;
      const cov = a / 255; // covered samples
      px[i] = cov ? Math.round(r / cov) : 0;
      px[i + 1] = cov ? Math.round(g / cov) : 0;
      px[i + 2] = cov ? Math.round(b / cov) : 0;
      px[i + 3] = Math.round(a / n);
    }
  }
  return px;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function encodePNG(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function svg() {
  const pts = (poly) => poly.map(([x, y]) => `${x * 512},${y * 512}`).join(' ');
  const hex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  const shapes = GLYPH.map((g) => `  <polygon points="${pts(g.poly)}" fill="${hex(g.color)}"/>`).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <rect width="512" height="512" rx="96" fill="#0f766e"/>
${shapes}
</svg>
`;
}

fs.mkdirSync(OUT, { recursive: true });
const jobs = [
  ['icon-192.png', 192, { radius: 0.1875 }],
  ['icon-512.png', 512, { radius: 0.1875 }],
  ['maskable-512.png', 512, { radius: 0, scale: 0.8 }],
  ['apple-touch-icon.png', 180, { radius: 0 }],
];
for (const [name, size, opts] of jobs) {
  fs.writeFileSync(path.join(OUT, name), encodePNG(size, draw(size, opts)));
  console.log('wrote', path.join('app/icons', name));
}
fs.writeFileSync(path.join(OUT, 'icon.svg'), svg());
console.log('wrote app/icons/icon.svg');
