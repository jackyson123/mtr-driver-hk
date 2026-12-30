#!/usr/bin/env node
// Generate uncompressed (lossless PNG) papercraft textures at build time.
// Separate 1024px PNG files in public/assets/ — never inlined, never minified.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets');
mkdirSync(OUT, { recursive: true });
let seed = 20261230;
const rng = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
class Img {
  constructor(w, h, [r, g, b]) {
    this.w = w; this.h = h;
    this.px = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) { this.px[i * 3] = r; this.px[i * 3 + 1] = g; this.px[i * 3 + 2] = b; }
  }
  rect(x0, y0, x1, y1, [r, g, b]) {
    for (let y = Math.max(0, y0); y < Math.min(this.h, y1); y++)
      for (let x = Math.max(0, x0); x < Math.min(this.w, x1); x++) {
        const i = (y * this.w + x) * 3;
        this.px[i] = r; this.px[i + 1] = g; this.px[i + 2] = b;
      }
  }
  grain(amt = 8) {
    for (let i = 0; i < this.px.length; i += 3) {
      const n = Math.floor(rng() * amt * 2 - amt);
      for (let k = 0; k < 3; k++) this.px[i + k] = Math.max(0, Math.min(255, this.px[i + k] + n));
    }
    // paper fibres: short pale strokes
    for (let f = 0; f < 3200; f++) {
      let x = Math.floor(rng() * this.w), y = Math.floor(rng() * this.h);
      const dx = rng() > 0.5 ? 1 : 0, len = 4 + Math.floor(rng() * 11);
      for (let s = 0; s < len; s++) {
        if (x < this.w && y < this.h) {
          const i = (y * this.w + x) * 3;
          for (let k = 0; k < 3; k++) this.px[i + k] = Math.min(255, this.px[i + k] + 14);
        }
        x += dx; y += dx ? 0 : 1;
      }
    }
  }
  save(name) {
    const raw = Buffer.alloc(this.h * (1 + this.w * 3));
    for (let y = 0; y < this.h; y++) {
      raw[y * (1 + this.w * 3)] = 0;
      raw.set(this.px.subarray(y * this.w * 3, (y + 1) * this.w * 3), y * (1 + this.w * 3) + 1);
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(this.w, 0); ihdr.writeUInt32BE(this.h, 4);
    ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
    const png = Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(raw, { level: 9 })), // PNG is lossless at any level: pixels uncompressed quality
      chunk('IEND', Buffer.alloc(0)),
    ]);
    writeFileSync(join(OUT, name), png);
    console.log(name, png.length, 'bytes');
  }
}

for (const [name, col] of [['paper-cream.png', [243, 236, 220]], ['paper-grey.png', [214, 214, 210]]]) {
  const img = new Img(1024, 1024, col); img.grain(7); img.save(name);
}
const PALETTES = [
  [[232, 222, 200], [178, 90, 70], [70, 92, 110]],
  [[214, 226, 222], [70, 120, 118], [52, 74, 92]],
  [[238, 214, 196], [196, 120, 74], [84, 84, 96]],
  [[222, 216, 232], [110, 96, 150], [60, 70, 96]],
  [[206, 222, 196], [92, 138, 92], [56, 82, 78]],
  [[240, 226, 210], [170, 70, 80], [72, 84, 104]],
];
PALETTES.forEach(([base, trim, win], i) => {
  const img = new Img(1024, 1024, base);
  for (let r = 0; r < 9; r++) for (let c = 0; c < 6; c++) {
    const x0 = 60 + c * 155, y0 = 50 + r * 92;
    img.rect(x0 - 5, y0 - 5, x0 + 95, y0 + 60, [250, 248, 240]);
    img.rect(x0, y0, x0 + 90, y0 + 55, rng() < 0.22 ? [255, 214, 130] : win);
    img.rect(x0 + 43, y0, x0 + 47, y0 + 55, [250, 248, 240]);
    if (rng() < 0.35) img.rect(x0 + 18, y0 + 58, x0 + 72, y0 + 80, [225, 225, 218]); // air-con
  }
  img.rect(0, 880, 1024, 1024, trim);                    // shopfront band
  img.rect(40, 900, 984, 1000, [250, 246, 236]);         // sign board (text via in-game signs)
  img.rect(70, 928, 954, 946, trim);
  img.rect(70, 958, 700, 972, trim);
  img.grain(6);
  img.save(`facade-${i}.png`);
});
{
  const img = new Img(1024, 256, [245, 243, 238]);
  img.rect(0, 0, 1024, 36, [200, 16, 46]);
  img.grain(5); img.save('station-board.png');
}
console.log('assets generated in public/assets/');
