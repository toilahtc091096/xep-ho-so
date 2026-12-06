'use strict';
// Chuyển Word, Excel, ảnh sang PDF.
const fs = require('node:fs/promises');
const { existsSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const sharp = require('sharp');

const fail = (status, message) => Object.assign(new Error(message), { status });
const SOFFICE = [process.env.SOFFICE_PATH, 'C:/Program Files/LibreOffice/program/soffice.exe', '/usr/bin/soffice', '/Applications/LibreOffice.app/Contents/MacOS/soffice'].find((p) => p && existsSync(p));
const LIMIT = 120000;

// Nhận ra Word / Excel theo nội dung. Trả { kind, ext } hoặc null
function officeType(buf, name) {
  const ext = (/\.([a-z]+)$/i.exec(name) || [])[1]?.toLowerCase();
  if (buf.toString('latin1', 0, 4) === 'PK\x03\x04') {
    if (buf.includes('word/document')) return { kind: 'word', ext: 'docx' };
    if (buf.includes('xl/workbook')) return { kind: 'excel', ext: buf.includes('xl/workbook.bin') ? 'xlsb' : 'xlsx' };
  }
  if (buf.toString('latin1', 0, 5) === '{\\rtf') return { kind: 'word', ext: 'rtf' };
  // định dạng cũ (.doc, .xls), hoặc .docx / .xlsx có mật khẩu
  if (buf.toString('hex', 0, 8) === 'd0cf11e0a1b11ae1') {
    if (/^(doc|docx|docm|dot)$/.test(ext)) return { kind: 'word', ext: 'doc' };
    if (/^(xls|xlsx|xlsm|xlsb)$/.test(ext)) return { kind: 'excel', ext: 'xls' };
  }
  return null;
}

function run(cmd, args) {
  return new Promise((ok) => {
    const p = spawn(cmd, args, { windowsHide: true });
    let err = '';
    let late = false;
    p.stderr.on('data', (d) => { err += d; });
    const t = setTimeout(() => { late = true; p.kill(); }, LIMIT);
    p.on('error', (e) => { clearTimeout(t); ok({ code: -1, err: e.message }); });
    p.on('close', (code) => { clearTimeout(t); ok({ code, err, late }); });
  });
}
// Office treo: chỉ tắt bản do công cụ mở ngầm (có cờ automation) sau thời điểm này, không đụng cửa sổ người dùng đang mở
const killHidden = (since) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
  `Get-CimInstance Win32_Process -Filter "Name='WINWORD.EXE' or Name='EXCEL.EXE'" | Where-Object { $_.CommandLine -match '(?i)[/-](automation|embedding)' -and $_.CreationDate -ge [DateTimeOffset]::FromUnixTimeMilliseconds(${since}).LocalDateTime } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`]);

// Mỗi lần chỉ chuyển 1 file: Office không chạy song song ổn định
let last = Promise.resolve();
function officeToPdf(buf, type) {
  const job = last.then(() => convert(buf, type));
  last = job.catch(() => {});
  return job;
}
async function convert(buf, type) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hoso-'));
  const src = path.join(dir, `in.${type.ext}`);
  const out = path.join(dir, 'in.pdf');
  try {
    await fs.writeFile(src, buf);
    const since = Date.now();
    let r = { code: -1, err: '' };
    if (process.platform === 'win32') {
      r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'office2pdf.ps1'), '-In', src, '-Out', out, '-Kind', type.kind]);
      if (r.late) await killHidden(since);
    }
    if (!existsSync(out) && SOFFICE) r = await run(SOFFICE, ['--headless', `-env:UserInstallation=file://${dir.startsWith('/') ? '' : '/'}${dir.replace(/\\/g, '/')}/profile`, '--convert-to', 'pdf', '--outdir', dir, src]);
    if (existsSync(out)) return await fs.readFile(out);
    console.error('Không chuyển được sang PDF:', r.err);
    if (r.late) throw fail(422, 'Chuyển sang PDF quá lâu. Mở file bằng Word / Excel rồi lưu thành PDF');
    if (/password|protected/i.test(r.err)) throw fail(422, 'File có mật khẩu. Bỏ mật khẩu rồi tải lại');
    if (/80040154|class not registered|ENOENT/i.test(r.err) || (!r.err && !SOFFICE && process.platform !== 'win32')) throw fail(422, 'Máy chạy công cụ chưa có Word / Excel hoặc LibreOffice. Lưu file thành PDF rồi tải lại');
    throw fail(422, 'Không chuyển được file này sang PDF (file trống hoặc hỏng). Lưu thành PDF rồi tải lại');
  } finally { await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {}); }
}

// Ảnh -> PDF 1 trang A4, giữ tỷ lệ, nhúng nguyên JPEG
async function imageToPdf(file) {
  const { data, info } = await sharp(file).rotate().flatten({ background: '#fff' }).toColourspace('srgb').jpeg({ quality: 92 }).toBuffer({ resolveWithObject: true });
  const [pw, ph] = info.width > info.height ? [842, 595] : [595, 842];
  const k = Math.min((pw - 36) / info.width, (ph - 36) / info.height);
  const [w, h] = [info.width * k, info.height * k];
  const draw = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${((pw - w) / 2).toFixed(2)} ${((ph - h) / 2).toFixed(2)} cm /I Do Q`;
  const objects = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /I 4 0 R >> >> /Contents 5 0 R >>`],
    [`<< /Type /XObject /Subtype /Image /Width ${info.width} /Height ${info.height} /ColorSpace /${info.channels === 1 ? 'DeviceGray' : 'DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode /Length ${data.length} >>\nstream\n`, data, '\nendstream'],
    [`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`],
  ];
  const out = [Buffer.from('%PDF-1.4\n')];
  let at = out[0].length;
  const push = (x) => { const b = Buffer.isBuffer(x) ? x : Buffer.from(x, 'latin1'); out.push(b); at += b.length; };
  const offsets = objects.map((o, i) => { const start = at; push(`${i + 1} 0 obj\n`); o.forEach(push); push('\nendobj\n'); return start; });
  const xref = at;
  push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(out);
}

module.exports = { officeType, officeToPdf, imageToPdf };
