// Vẽ 1 trang PDF ra ảnh. Chạy ở tiến trình riêng (preview.js gọi), để PDF hỏng không làm treo công cụ.
// node pdfpage.mjs <file.pdf> <trang> <bề ngang> <file ra .webp>   -> in ra số trang
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const [file, page, width, out] = process.argv.slice(2);
const root = path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')).replace(/\\/g, '/');
const doc = await getDocument({
  data: new Uint8Array(fs.readFileSync(file)), isEvalSupported: false, verbosity: 0, useSystemFonts: true,
  cMapUrl: `${root}/cmaps/`, cMapPacked: true, standardFontDataUrl: `${root}/standard_fonts/`, wasmUrl: `${root}/wasm/`, iccUrl: `${root}/iccs/`,
}).promise;
const p = await doc.getPage(Math.min(Number(page), doc.numPages));
const base = p.getViewport({ scale: 1 });
// trang quá dài thì thu nhỏ, kẻo ảnh quá lớn
const scale = Math.min(Number(width) / base.width, 4000 / base.height);
const viewport = p.getViewport({ scale });
const canvas = createCanvas(Math.max(1, Math.round(viewport.width)), Math.max(1, Math.round(viewport.height)));
const canvasContext = canvas.getContext('2d');
await p.render({ canvas, canvasContext, viewport, background: '#fff' }).promise;
fs.writeFileSync(out, await canvas.encode('webp', 85));
process.stdout.write(`pages=${doc.numPages}`);
process.exit(0);
