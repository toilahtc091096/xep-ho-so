'use strict';
// Chữ ký người mời: có thư mời thì cắt chữ ký thật ở cuối thư; không có thư mời thì cắt phần tên in trên CCCD có ảnh.
const sharp = require('sharp');

const W = 1200; // bề ngang dùng để dò
const CELL = 10;

// Dò mực xanh ở nửa dưới thư (thư scan là chữ in đen, chữ ký bút xanh). Trả khung theo tỷ lệ 0-1, hoặc null
async function findInk(file) {
  const { data, info } = await sharp(file).rotate().resize({ width: W }).flatten({ background: '#fff' }).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: hh, channels: c } = info;
  const top = Math.floor(hh * 0.45);
  const cols = Math.ceil(w / CELL);
  const rows = Math.ceil(hh / CELL);
  const cells = new Uint16Array(cols * rows);
  let total = 0;
  for (let y = top; y < hh; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * c;
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    if (b - r > 22 && b - g > 8 && r < 205) { cells[Math.floor(y / CELL) * cols + Math.floor(x / CELL)]++; total++; }
  }
  // quá nhiều màu xanh: ảnh ám màu, không phải mực
  if (total < 40 || total > w * (hh - top) * 0.03) return null;

  const seen = new Uint8Array(cells.length);
  let best = null;
  for (let s = 0; s < cells.length; s++) {
    if (seen[s] || cells[s] < 2) continue;
    const box = { n: 0, x0: cols, y0: rows, x1: 0, y1: 0 };
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const k = stack.pop();
      const x = k % cols;
      const y = (k - x) / cols;
      box.n += cells[k];
      box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x); box.y0 = Math.min(box.y0, y); box.y1 = Math.max(box.y1, y);
      // nối các nét cách nhau tới 3 ô
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        const nx = x + dx; const ny = y + dy; const m = ny * cols + nx;
        if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && !seen[m] && cells[m] >= 2) { seen[m] = 1; stack.push(m); }
      }
    }
    if (!best || box.n > best.n) best = box;
  }
  if (!best || best.n < 40) return null;
  const f = { x: best.x0 * CELL / w, y: best.y0 * CELL / hh, w: (best.x1 - best.x0 + 1) * CELL / w, h: (best.y1 - best.y0 + 1) * CELL / hh };
  return f.w > 0.02 && f.w < 0.5 && f.h < 0.25 ? f : null;
}

// box theo tỷ lệ 0-1 của ảnh đã xoay; pad = phần nới thêm mỗi bên; angle = độ xoay theo chiều kim đồng hồ, góc lẻ thì ảnh nở ra, phần trống tô trắng. Trả PNG
async function crop(file, box, pad = 0, angle = 0) {
  let { data, info } = await sharp(file).rotate().flatten({ background: '#fff' }).png().toBuffer({ resolveWithObject: true });
  if (angle % 360) ({ data, info } = await sharp(data).rotate(angle, { background: '#fff' }).flatten({ background: '#fff' }).png().toBuffer({ resolveWithObject: true }));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const extra = pad * box.w * info.width;
  const extraY = pad * box.h * info.height; // nới dọc ít thôi, kẻo dính dòng chữ in phía trên
  const left = Math.round(clamp(box.x * info.width - extra, 0, info.width - 1));
  const top = Math.round(clamp(box.y * info.height - extraY, 0, info.height - 1));
  const right = Math.round(clamp((box.x + box.w) * info.width + extra, left + 1, info.width));
  const bottom = Math.round(clamp((box.y + box.h) * info.height + extraY, top + 1, info.height));
  return sharp(data).extract({ left, top, width: right - left, height: bottom - top }).png().toBuffer();
}

// aiBox = khung GPT chỉ ra, thang 0-1000. Dùng khi không thấy mực xanh (bút đen)
async function fromLetter(file, aiBox) {
  const ink = await findInk(file);
  if (ink) return crop(file, ink, 0.12);
  const b = aiBox && { x: aiBox.x / 1000, y: aiBox.y / 1000, w: aiBox.w / 1000, h: aiBox.h / 1000 };
  return b && b.w > 0.02 && b.h > 0.005 && b.w < 0.6 && b.h < 0.3 && b.y > 0.3 ? crop(file, b, 0.15) : null;
}

// Không có thư mời: cắt phần tên in trên mặt CCCD có ảnh. aiBox thang 0-1000
async function fromIdName(file, aiBox) {
  const b = aiBox && { x: aiBox.x / 1000, y: aiBox.y / 1000, w: aiBox.w / 1000, h: aiBox.h / 1000 };
  return b && b.w > 0.03 && b.h > 0.01 && b.w < 0.7 && b.h < 0.3 && b.x + b.w <= 1.01 && b.y + b.h <= 1.01 ? crop(file, b, 0.12) : null;
}

module.exports = { fromLetter, fromIdName, findInk, crop };
