/* 生成 PWA / Android 图标（无第三方依赖） */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}
function encodePNG(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
function roundedDist(x, y, cx, cy, hw, hh, r) {
  const dx = Math.abs(x - cx) - (hw - r);
  const dy = Math.abs(y - cy) - (hh - r);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}
function render(size) {
  const buf = Buffer.alloc(size * size * 4);
  const set = (x, y, r, g, b, a = 255) => {
    const i = (y * size + x) * 4;
    buf[i] = r; buf[i + 1] = g; buf[i + 2] = b; buf[i + 3] = a;
  };
  const gold = [226, 185, 104];
  const tile = { x: size * 0.23, y: size * 0.15, w: size * 0.54, h: size * 0.70 };
  const tileCx = tile.x + tile.w / 2, tileCy = tile.y + tile.h / 2;
  const baseH = size * 0.055;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // 背景径向渐变
      const d = Math.hypot(x - size / 2, y - size / 2) / (size * 0.72);
      const k = Math.min(1, d);
      let r = Math.round(30 - 22 * k), g = Math.round(110 - 80 * k), b = Math.round(86 - 62 * k);
      // 金色外框
      const frameD = roundedDist(x, y, size / 2, size / 2, size * 0.44, size * 0.44, size * 0.11);
      if (frameD <= 0 && frameD > -size * 0.022) { r = gold[0]; g = gold[1]; b = gold[2]; }
      // 麻将牌绿色底边
      const baseD = roundedDist(x, y, tileCx, tile.y + tile.h + baseH * 0.25, tile.w / 2, tile.h / 2 + baseH * 0.5, size * 0.05);
      if (baseD <= 0) { r = 26; g = 135; b = 95; }
      // 象牙白牌面
      const faceD = roundedDist(x, y, tileCx, tileCy, tile.w / 2, tile.h / 2, size * 0.05);
      if (faceD <= 0) {
        const gloss = Math.max(0, 1 - (y - tile.y) / (tile.h * 0.45));
        r = Math.round(248 - 10 * (1 - gloss));
        g = Math.round(242 - 12 * (1 - gloss));
        b = Math.round(222 - 18 * (1 - gloss));
        if (faceD > -size * 0.008) { r = 198; g = 180; b = 142; }
        // 红色「中」字
        const nx = (x - tile.x) / tile.w, ny = (y - tile.y) / tile.h;
        const inBox = nx > 0.23 && nx < 0.77 && ny > 0.26 && ny < 0.58 &&
          (nx < 0.32 || nx > 0.68 || ny < 0.34 || ny > 0.50);
        const inStem = nx > 0.46 && nx < 0.54 && ny > 0.15 && ny < 0.88;
        if (inBox || inStem) { r = 185; g = 39; b = 35; }
      }
      set(x, y, r, g, b);
    }
  }
  return encodePNG(size, buf);
}

if (process.argv[2] && process.argv[3]) {
  const size = Number(process.argv[2]);
  fs.writeFileSync(process.argv[3], render(size));
  console.log('written', process.argv[3], size);
} else {
  const outDir = path.join(__dirname, '..', 'public');
  for (const size of [192, 512]) {
    const file = path.join(outDir, `icon-${size}.png`);
    fs.writeFileSync(file, render(size));
    console.log('written', file, fs.statSync(file).size, 'bytes');
  }
}
