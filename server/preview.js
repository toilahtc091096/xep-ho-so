'use strict';
// Ảnh xem trước của PDF, vẽ 1 lần rồi lưu lại.
const path = require('node:path');
const fsp = require('node:fs/promises');
const { existsSync } = require('node:fs');
const { execFile } = require('node:child_process');

const running = new Map(); // file ra -> việc đang làm, để 2 người mở cùng lúc chỉ vẽ 1 lần
const waiting = [];
let active = 0;
const turn = () => new Promise((ok) => { waiting.push(ok); next(); });
function next() { while (active < 3 && waiting.length) { active++; waiting.shift()(); } }

// Trả số trang (0 nếu ảnh đã có sẵn từ trước)
function render(file, page, width, out) {
  if (existsSync(out)) return Promise.resolve(0);
  if (running.has(out)) return running.get(out);
  const job = (async () => {
    await turn();
    const tmp = `${out}.${process.pid}.tmp`;
    try {
      const pages = await new Promise((ok, no) => {
        execFile(process.execPath, ['--max-old-space-size=1024', path.join(__dirname, 'pdfpage.mjs'), file, String(page), String(width), tmp], { timeout: 30000, windowsHide: true, env: { SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, PATH: process.env.PATH } },
          (e, stdout) => (e ? no(e) : ok(Number((/pages=(\d+)/.exec(stdout) || [])[1]) || 1)));
      });
      await fsp.rename(tmp, out);
      return pages;
    } catch (e) {
      await fsp.rm(tmp, { force: true });
      console.error('Không vẽ được PDF:', String(e.message).split('\n').slice(0, 3).join(' '));
      throw Object.assign(new Error('Không xem trước được PDF này'), { status: 422 });
    } finally { active--; next(); running.delete(out); }
  })();
  running.set(out, job);
  return job;
}

module.exports = { render };
