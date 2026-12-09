'use strict';
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const express = require('express');
const sharp = require('sharp');
const cfg = require('./config');
const db = require('./db');
const auth = require('./auth');
const ai = require('./ai');
const r2 = require('./r2');
const people = require('./people');
const N = require('./naming');
const mistakes = require('./mistakes');
const cost = require('./cost');
const signature = require('./signature');
const convert = require('./convert');
const preview = require('./preview');
const { slug } = require('../src/file_check.js');

const { fail } = auth;
const MB = 1024 * 1024;
const VISAS = ['L', 'M', 'F', 'X1', 'X2', 'Q1', 'Q2', 'S2'];
const FILES = path.join(cfg.dataDir, 'files');
const fileOf = (img) => path.join(FILES, String(img.batch_id), `${img.sha}.${img.ext}`);
const pageOf = (img, n) => path.join(FILES, String(img.batch_id), `${img.sha}.p${n}.webp`);
const thumbOf = (img) => path.join(FILES, String(img.batch_id), `${img.sha}.thumb.webp`);

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'SAMEORIGIN' });
  if (!req.path.endsWith('/file')) res.set('Content-Security-Policy', "default-src 'self'; img-src 'self' blob: data:; frame-ancestors 'self'; base-uri 'none'; form-action 'self'");
  next();
});
app.use(express.static(path.join(cfg.root, 'public')));
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  // trang lạ không gửi được header này nếu chưa được cho phép
  if (!['GET', 'HEAD'].includes(req.method) && req.headers['x-app'] !== '1') throw fail(403, 'Yêu cầu không hợp lệ');
  next();
});
app.use('/api', express.json({ limit: '1mb' }));
app.post('/api/login', auth.login);
app.post('/api/logout', auth.logout);
app.use('/api', auth.required);
auth.routes(app);
mistakes.routes(app);
cost.routes(app);

// ---------- Đọc dữ liệu, kèm kiểm quyền ----------
const num = (v) => Number(v) || 0;
function batchFor(req, id) {
  const b = db.get('SELECT b.*, u.name user_name FROM batches b JOIN users u ON u.id = b.user_id WHERE b.id = ?', num(id));
  if (!b || (req.user.role !== 'admin' && b.user_id !== req.user.id)) throw fail(404, 'Không có đợt này');
  return b;
}
function dossierFor(req, id) {
  const d = db.get('SELECT * FROM dossiers WHERE id = ?', num(id));
  if (!d) throw fail(404, 'Không có hồ sơ này');
  return { d, batch: batchFor(req, d.batch_id) };
}
function imageFor(req, id) {
  const img = db.get('SELECT * FROM images WHERE id = ?', num(id));
  if (!img) throw fail(404, 'Không có ảnh này');
  return { img, batch: batchFor(req, img.batch_id) };
}
function itemFor(req, id) {
  const item = db.get('SELECT * FROM items WHERE id = ?', num(id));
  if (!item) throw fail(404, 'Không có file này');
  return { item, ...dossierFor(req, item.dossier_id) };
}
const imagesOf = (batchId) => db.all('SELECT * FROM images WHERE batch_id = ? ORDER BY ts, id', batchId)
  .map((i) => {
    const override = JSON.parse(i.override);
    return { ...i, override, analysis: i.analysis ? people.normalize(JSON.parse(i.analysis), override) : null };
  });
const activeItems = (dossierId) => db.all('SELECT i.*, m.ext, m.sha, m.size, m.orig_name, m.batch_id FROM items i JOIN images m ON m.id = i.image_id WHERE i.dossier_id = ? AND i.removed = 0', dossierId);
const touch = (batchId) => db.run('UPDATE batches SET updated = ? WHERE id = ?', Date.now(), batchId);

// Mọi thứ cần để đặt tên: ảnh, người, chủ giấy, lựa chọn (tự đoán + phần người dùng đã lưu)
function load(batch) {
  const images = imagesOf(batch.id);
  const ppl = JSON.parse(db.get('SELECT people FROM batches WHERE id = ?', batch.id).people);
  const owners = people.ownersOf(images, ppl);
  const auto = people.defaultSetup(images, ppl, owners);
  const saved = JSON.parse(db.get('SELECT setup FROM batches WHERE id = ?', batch.id).setup);
  const setup = { ...auto, ...saved, rel: {} };
  for (const a of new Set([...Object.keys(auto.rel), ...Object.keys(saved.rel || {})])) setup.rel[a] = { ...auto.rel[a], ...saved.rel?.[a] };
  return { images, people: ppl, owners, auto, setup, saved: !!saved.visa };
}
function refreshPeople(batchId) {
  const b = db.get('SELECT people FROM batches WHERE id = ?', batchId);
  if (b) db.run('UPDATE batches SET people = ?, updated = ? WHERE id = ?', JSON.stringify(people.buildPeople(imagesOf(batchId), JSON.parse(b.people))), Date.now(), batchId);
}

function view(batch) {
  const s = load(batch);
  const built = N.buildAll(s.images, s.people, s.owners, s.setup);
  const dossiers = db.all('SELECT * FROM dossiers WHERE batch_id = ? ORDER BY id', batch.id).map((d) => {
    const items = activeItems(d.id);
    const ignored = JSON.parse(d.ignored);
    const names = N.checkNames(items.map((i) => ({ rel: `${i.stem}.${i.ext}`, size: i.size })), s.setup);
    const remote = new Map(db.all('SELECT key, sha FROM r2_objects WHERE dossier_id = ?', d.id).map((o) => [o.key, o.sha]));
    const keys = new Set();
    const list = items.map((i, n) => {
      const key = `${r2.folderKey(d.folder)}${i.stem}.${i.ext}`;
      keys.add(key);
      return {
        id: i.id, imageId: i.image_id, slot: i.slot, stem: i.stem, ext: i.ext, size: i.size, suggested: i.suggested, reason: i.reason, locked: !!i.locked,
        issues: names.files[n].issues, cloud: remote.get(key) === i.sha ? 'synced' : remote.size ? 'changed' : 'none',
      };
    }).sort((a, b) => a.stem.localeCompare(b.stem, undefined, { numeric: true }));
    const warnings = [
      ...N.contentWarnings(s.images, s.people, s.owners, s.setup, d.person_id, items),
      ...names.folder.filter((f) => f.level !== 'info').map((f) => ({ id: `t:${f.msg}`, msg: f.msg, imageId: 0, level: f.level })),
    ].map((w) => ({ ...w, ignored: ignored.includes(w.id) }));
    return { id: d.id, personId: d.person_id, title: d.title, folder: d.folder, path: r2.folderKey(d.folder), items: list, warnings, stale: [...remote.keys()].filter((k) => !keys.has(k)).length, pushed: remote.size };
  });
  const used = new Set(dossiers.flatMap((d) => d.items.map((i) => i.imageId)));
  return {
    id: batch.id, name: batch.name, userName: batch.user_name, saved: s.saved, people: s.people.map(({ edit, mentions, ...p }) => p), setup: s.setup,
    images: s.images.map((i) => ({
      id: i.id, v: i.sha.slice(0, 10), cropped: JSON.parse(i.history).length, name: i.orig_name, ext: i.ext, size: i.size, ts: i.ts, status: i.status, error: i.error, analysis: i.analysis, source: i.source, pages: i.pages,
      type: i.override.doc_type || i.analysis?.doc_type || '', owner: s.owners[i.id] || '', used: used.has(i.id),
      why: used.has(i.id) ? '' : built.unused[i.id] || 'Chưa xếp vào hồ sơ nào',
    })),
    dossiers, labels: N.DOC_LABEL, slots: VISAS.includes(s.setup.visa) ? N.slotsFor(s.setup.visa, s.setup.region) : [],
    cost: cost.ofBatch(batch.id),
    ready: { ai: !!cfg.openai.key, r2: r2.missing() },
    house: batch.house, houses: HOUSES, houseLocked: pushedBatch(batch.id),
  };
}
const sendView = (res, batch) => res.json(view(batch));

// Thư mục gốc chứa nhiều ảnh nhất của hồ sơ. '' nếu ảnh được thả lẻ
function dirOf(images, items) {
  const n = new Map();
  for (const it of items) {
    const d = images.find((i) => i.id === it.imageId)?.dir;
    if (d) n.set(d, (n.get(d) || 0) + 1);
  }
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}
// Xếp lại toàn bộ. Những gì người dùng đã sửa tay (locked) hoặc đã bỏ (removed) thì giữ nguyên
// prev = lựa chọn cũ: nếu tên thư mục vẫn là tên tự sinh và chưa đẩy R2 thì đổi theo lựa chọn mới
function arrange(batch, prev) {
  const s = load(batch);
  const { dossiers } = N.buildAll(s.images, s.people, s.owners, s.setup);
  for (const d of db.all('SELECT * FROM dossiers WHERE batch_id = ?', batch.id)) {
    if (dossiers.some((x) => x.personId === d.person_id)) continue;
    if (db.get('SELECT 1 x FROM r2_objects WHERE dossier_id = ?', d.id)) throw fail(409, `Hồ sơ ${d.title} đã đẩy lên R2, không bỏ ra được`);
    db.run('DELETE FROM dossiers WHERE id = ?', d.id);
  }
  for (const x of dossiers) {
    const p = s.people.find((y) => y.id === x.personId);
    const title = p.name || p.han || 'Chưa rõ tên';
    let d = db.get('SELECT * FROM dossiers WHERE batch_id = ? AND person_id = ?', batch.id, x.personId);
    const dir = dirOf(s.images, x.items);
    if (!d) {
      const base = N.folderName(s.setup, p, dir);
      let folder = base;
      for (let n = 2; db.get('SELECT 1 x FROM dossiers WHERE folder = ?', folder); n++) folder = `${base}-${n}`;
      db.run('INSERT INTO dossiers (batch_id, person_id, title, folder) VALUES (?, ?, ?, ?)', batch.id, x.personId, title, folder);
      d = db.get('SELECT * FROM dossiers WHERE batch_id = ? AND person_id = ?', batch.id, x.personId);
    } else {
      const was = prev?.people.find((y) => y.id === x.personId);
      const next = N.folderName(s.setup, p, dir);
      // tên cũ là tên tự sinh (theo lựa chọn cũ, hoặc kiểu cũ theo tên người) và chưa đẩy R2 thì đổi theo
      const made = [was && N.folderName(prev.setup, was, dir), N.folderName(s.setup, p)].filter(Boolean);
      const auto = made.some((m) => d.folder === m || d.folder.startsWith(`${m}-`) && /^\d+$/.test(d.folder.slice(m.length + 1)))
        && !db.get('SELECT 1 x FROM r2_objects WHERE dossier_id = ?', d.id);
      const free = !db.get('SELECT 1 x FROM dossiers WHERE folder = ? AND id <> ?', next, d.id);
      db.run('UPDATE dossiers SET title = ?, folder = ? WHERE id = ?', title, auto && free ? next : d.folder, d.id);
    }

    db.run('DELETE FROM items WHERE dossier_id = ? AND locked = 0 AND removed = 0', d.id);
    const kept = db.all('SELECT * FROM items WHERE dossier_id = ?', d.id);
    const used = kept.filter((k) => !k.removed).map((k) => k.stem);
    for (const it of x.items) {
      // đã có chữ ký do người dùng chọn thì không thêm chữ ký tự cắt
      if (/^[qs]chuki$/.test(it.slot) && kept.some((k) => !k.removed && k.slot === it.slot)) continue;
      if (kept.some((k) => k.image_id === it.imageId && (N.slotOfStem(k.suggested || k.stem) === it.slot || (!k.removed && k.slot === it.slot)))) continue;
      const clash = used.some((u) => u.toLowerCase() === it.stem.toLowerCase());
      const stem = clash ? N.nextStem(it.slot, used, s.images.find((i) => i.id === it.imageId).orig_name) : it.stem;
      used.push(stem);
      db.run('INSERT INTO items (dossier_id, image_id, slot, stem, suggested, reason) VALUES (?, ?, ?, ?, ?, ?)', d.id, it.imageId, it.slot, stem, stem, it.reason);
    }
    renumber(d.id);
  }
  touch(batch.id);
}
// Lưu 1 ảnh cắt ra thành ảnh mới trong đợt. Trả về id
async function saveCrop(src, png, analysis, name, override = {}) {
  const sha = crypto.createHash('sha256').update(png).digest('hex');
  const old = db.get('SELECT id FROM images WHERE batch_id = ? AND sha = ?', src.batch_id, sha);
  if (old) return old.id;
  await fsp.writeFile(path.join(FILES, String(src.batch_id), `${sha}.png`), png);
  return Number(db.run('INSERT INTO images (batch_id, orig_name, ext, size, sha, ts, status, analysis, source, override) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    src.batch_id, name, 'png', png.length, sha, Date.now(), analysis ? 'done' : 'new', analysis && JSON.stringify(analysis), src.id, JSON.stringify(override)).lastInsertRowid);
}
const SIGNATURE = { doc_type: 'signature', people: [], visa_type: '', stay_days: 0, signature_clear: true, confidence: 'high', summary: 'Chữ ký cắt từ thư mời.' };
const ID_NAME = { ...SIGNATURE, cut: 'id_name', summary: 'Tên người mời cắt từ CCCD, dùng làm chữ ký vì không có thư mời.' };
const typeOf = (i) => people.effective(i).doc_type;
// Thư mời nào chưa có chữ ký cắt ra thì cắt. Không có thư mời và chưa có ảnh chữ ký: cắt tên in trên CCCD có ảnh của người mời
async function cutSignatures(batch, x) {
  const images = imagesOf(batch.id);
  const cutFrom = (i) => images.some((y) => y.source === i.id && typeOf(y) === 'signature');
  for (const i of images) {
    if (typeOf(i) !== 'family_invitation' || i.ext === 'pdf' || cutFrom(i)) continue;
    try {
      const png = await signature.fromLetter(fileOf(i), i.analysis?.signature_box);
      if (png) await saveCrop(i, png, SIGNATURE, `chu_ky_thu_moi_${i.id}.png`);
    } catch (e) { console.error('Không cắt được chữ ký:', e.message); } // vẫn tạo hồ sơ, có cảnh báo thiếu chữ ký
  }
  const signs = ['Q1', 'Q2'].includes(x.visa) || (x.visa === 'S2' && x.region !== 'north');
  if (!signs || !x.inviter || images.some((i) => typeOf(i) === 'family_invitation')) return;
  const { owners } = load(batch);
  // đã có ảnh chữ ký khách gửi / người làm tự cắt thì thôi
  if (images.some((i) => typeOf(i) === 'signature' && i.analysis?.cut !== 'id_name' && (!owners[i.id] || owners[i.id] === x.inviter))) return;
  const card = images.filter((i) => ['cn_id_front', 'vn_id_front'].includes(typeOf(i)) && owners[i.id] === x.inviter && i.ext !== 'pdf')
    .sort((a, b) => (typeOf(a) === 'cn_id_front' ? 0 : 1) - (typeOf(b) === 'cn_id_front' ? 0 : 1) || b.ts - a.ts)[0];
  if (!card || cutFrom(card)) return;
  try {
    const old = card.analysis?.signature_box;
    const box = old?.w > 0 && old?.h > 0 ? old : cfg.openai.key ? await ai.nameBox(fileOf(card), (model, usage) => cost.record(batch, card.id, model, usage)) : null;
    const png = await signature.fromIdName(fileOf(card), box);
    if (png) await saveCrop(card, png, ID_NAME, `ten_cccd_${card.id}.png`, { person_id: x.inviter });
  } catch (e) { console.error('Không cắt được tên trên CCCD:', e.message); }
}
const hasDossiers = (batch) => !!db.get('SELECT 1 x FROM dossiers WHERE batch_id = ?', batch.id);
// ---------- Nhà: mỗi nhà 1 bucket R2 ----------
const HOUSES = cfg.r2.houses.map(({ id, name }) => ({ id, name }));
const pushedBatch = (batchId) => !!db.get('SELECT 1 x FROM r2_objects r JOIN dossiers d ON d.id = r.dossier_id WHERE d.batch_id = ?', batchId);
function bucketFor(batch) {
  // đợt cũ chưa chọn nhà mà đã đẩy: vẫn dùng bucket chung R2_BUCKET như trước
  if (!batch.house && HOUSES.length && !pushedBatch(batch.id)) throw fail(400, 'Chưa chọn nhà cho đợt này. Chọn nhà ở đầu trang đợt');
  const b = r2.bucketOf(batch.house);
  if (!b) throw fail(400, batch.house ? `Chưa có R2_BUCKET_${batch.house.toUpperCase()} trong .env` : 'Chưa có bucket nào trong .env. Thêm R2_BUCKET_<TÊN NHÀ>');
  return b;
}

// ---------- Đợt ----------
app.get('/api/batches', (req, res) => {
  const all = req.user.role === 'admin';
  res.json(db.all(`SELECT b.id, b.name, b.house, b.created, b.updated, u.name userName, (SELECT COUNT(*) FROM images i WHERE i.batch_id = b.id) images
    FROM batches b JOIN users u ON u.id = b.user_id WHERE ${all ? '1 = 1' : 'b.user_id = ?'} ORDER BY b.updated DESC LIMIT 500`, ...(all ? [] : [req.user.id]))
    .map((b) => ({
      ...b,
      house: HOUSES.find((x) => x.id === b.house)?.name || '',
      cost: cost.ofBatch(b.id),
      dossiers: db.all(`SELECT d.title, (SELECT COUNT(*) FROM items i WHERE i.dossier_id = d.id AND i.removed = 0) files,
        (SELECT COUNT(*) FROM r2_objects r WHERE r.dossier_id = d.id) pushed FROM dossiers d WHERE d.batch_id = ?`, b.id),
    })));
});
app.post('/api/batches', (req, res) => {
  const now = Date.now();
  const name = String(req.body?.name || '').trim().slice(0, 100) || `Đợt ${new Date(now).toLocaleString('vi-VN')}`;
  // nhà mặc định: nhà của đợt gần nhất người này làm, hoặc nhà duy nhất
  const last = db.get("SELECT house FROM batches WHERE user_id = ? AND house <> '' ORDER BY created DESC LIMIT 1", req.user.id)?.house;
  const house = HOUSES.some((x) => x.id === last) ? last : HOUSES.length === 1 ? HOUSES[0].id : '';
  res.json({ id: Number(db.run('INSERT INTO batches (user_id, name, house, created, updated) VALUES (?, ?, ?, ?, ?)', req.user.id, name, house, now, now).lastInsertRowid) });
});
app.get('/api/batches/:id', (req, res) => sendView(res, batchFor(req, req.params.id)));
app.patch('/api/batches/:id', (req, res) => {
  const b = batchFor(req, req.params.id);
  const { name, house } = req.body || {};
  if (name !== undefined) {
    const n = String(name).trim().slice(0, 100);
    if (!n) throw fail(400, 'Tên đợt không được trống');
    db.run('UPDATE batches SET name = ? WHERE id = ?', n, b.id);
  }
  if (house !== undefined && house !== b.house) {
    if (!HOUSES.some((x) => x.id === house)) throw fail(400, 'Không có nhà này');
    if (pushedBatch(b.id)) throw fail(409, 'Đợt đã đẩy lên R2 của nhà khác, không đổi nhà được');
    db.run('UPDATE batches SET house = ? WHERE id = ?', house, b.id);
  }
  res.json({ ok: true });
});
app.delete('/api/batches/:id', async (req, res) => {
  const b = batchFor(req, req.params.id);
  if (req.user.role !== 'admin') throw fail(403, 'Chỉ quản trị được xoá đợt');
  // r2=1: xoá cả file công cụ đã đẩy lên R2. Lỗi giữa chừng thì dừng, đợt còn nguyên để xoá lại
  if (req.query.r2 === '1' && pushedBatch(b.id)) for (const d of db.all('SELECT * FROM dossiers WHERE batch_id = ?', b.id)) await wipeR2(b, d, false);
  mistakes.dropDrafts(b.id);
  db.run('DELETE FROM batches WHERE id = ?', b.id);
  await fsp.rm(path.join(FILES, String(b.id)), { recursive: true, force: true });
  res.json({ ok: true });
});

// ---------- Ảnh ----------
function sniff(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (b.toString('latin1', 0, 5) === '%PDF-') return 'pdf';
  return '';
}
const INFO = JSON.stringify({ doc_type: 'info_file' });
// Thân yêu cầu là nội dung file. Word, Excel được chuyển sang PDF: POST /images?name=…&mtime=…
app.post('/api/batches/:id/images', async (req, res) => {
  const b = batchFor(req, req.params.id);
  const name = path.basename(String(req.query.name || 'file').replace(/\\/g, '/')).slice(0, 250);
  const dir = path.join(FILES, String(b.id));
  await fsp.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `up-${crypto.randomUUID()}`);
  const h = crypto.createHash('sha256');
  let size = 0;
  try {
    await pipeline(req, new Transform({
      transform(c, _, cb) { size += c.length; if (size > 50 * MB) return cb(fail(413, 'File quá 50 MB')); h.update(c); cb(null, c); },
    }), fs.createWriteStream(tmp));
    const fd = await fsp.open(tmp);
    const head = Buffer.alloc(16);
    await fd.read(head, 0, 16, 0);
    await fd.close();
    let type = sniff(head);
    let sha = h.digest('hex');
    let orig = null;
    const folder = String(req.query.dir || '').trim().slice(0, 200);
    const dup = db.get('SELECT id FROM images WHERE batch_id = ? AND (sha = ? OR orig_sha = ?)', b.id, sha, sha);
    // ảnh tải trước khi có cột dir: thả lại cả thư mục thì nhận tên thư mục gốc
    if (dup && folder) db.run("UPDATE images SET dir = ? WHERE id = ? AND dir = ''", folder, dup.id);
    if (dup) return res.json({ id: dup.id, duplicate: true });
    if (!type) {
      const raw = await fsp.readFile(tmp);
      const office = convert.officeType(raw, name);
      if (!office) throw fail(415, 'Chỉ nhận ảnh JPG, PNG, WEBP, file PDF, Word, Excel');
      const pdf = await convert.officeToPdf(raw, office);
      await fsp.writeFile(tmp, pdf);
      orig = sha; sha = crypto.createHash('sha256').update(pdf).digest('hex'); type = 'pdf'; size = pdf.length;
    }
    const ext = type === 'jpg' && /\.jpeg$/i.test(name) ? 'jpeg' : type; // theo nội dung thật, không theo đuôi
    // tên Zalo bắt đầu bằng thời điểm gửi, tính bằng mili giây
    const ts = Number((/^(\d{13})_/.exec(name) || [])[1]) || num(req.query.mtime) || Date.now();
    await fsp.rename(tmp, path.join(dir, `${sha}.${ext}`));
    // file thả vào ô info: không cho AI đọc, khỏi tốn phí và khỏi lẫn người trong đó vào danh sách
    const info = req.query.info === '1';
    const r = db.run('INSERT INTO images (batch_id, orig_name, ext, size, sha, ts, orig_sha, status, override, dir) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
      b.id, name, ext, size, sha, ts, orig, info ? 'done' : 'new', info ? INFO : '{}', folder);
    touch(b.id);
    res.json({ id: Number(r.lastInsertRowid), duplicate: !r.changes });
  } finally { await fsp.rm(tmp, { force: true }); }
});
app.get('/api/images/:id/file', (req, res) => {
  const { img } = imageFor(req, req.params.id);
  res.set('Cache-Control', 'private, max-age=3600').type(r2.MIME[img.ext]).sendFile(fileOf(img), { cacheControl: false, dotfiles: 'allow' });
});
async function pdfPage(img, page, width, out) {
  const pages = await preview.render(fileOf(img), page, width, out);
  if (pages && pages !== img.pages) db.run('UPDATE images SET pages = ? WHERE id = ?', pages, img.id);
  return pages || img.pages;
}
// Xem PDF trong công cụ: số trang, rồi từng trang dạng ảnh
app.get('/api/images/:id/pages', async (req, res) => {
  const { img } = imageFor(req, req.params.id);
  if (img.ext !== 'pdf') throw fail(400, 'Không phải PDF');
  res.json({ pages: img.pages || await pdfPage(img, 1, 1300, pageOf(img, 1)) });
});
app.get('/api/images/:id/page/:n', async (req, res) => {
  const { img } = imageFor(req, req.params.id);
  const n = num(req.params.n);
  if (img.ext !== 'pdf' || !Number.isInteger(n) || n < 1 || n > Math.max(1, img.pages)) throw fail(404, 'Không có trang này');
  await pdfPage(img, n, 1300, pageOf(img, n));
  res.set('Cache-Control', 'private, max-age=86400').type('image/webp').sendFile(pageOf(img, n), { cacheControl: false, dotfiles: 'allow' });
});
app.get('/api/images/:id/thumb', async (req, res) => {
  const { img } = imageFor(req, req.params.id);
  const out = thumbOf(img);
  if (img.ext === 'pdf') await pdfPage(img, 1, 520, out);
  else if (!fs.existsSync(out)) {
    const buf = await sharp(fileOf(img)).rotate().resize(520, 520, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
    await fsp.writeFile(out, buf);
  }
  res.set('Cache-Control', 'private, max-age=86400').type('image/webp').sendFile(out, { cacheControl: false, dotfiles: 'allow' });
});
app.delete('/api/images/:id', async (req, res) => {
  const { img, batch } = imageFor(req, req.params.id);
  if (db.get('SELECT 1 x FROM items WHERE image_id = ? AND removed = 0', img.id)) throw fail(409, 'Ảnh đang nằm trong hồ sơ. Bỏ ra khỏi hồ sơ trước');
  db.run('DELETE FROM images WHERE id = ?', img.id);
  await fsp.rm(fileOf(img), { force: true });
  for (const o of JSON.parse(img.history)) await fsp.rm(fileOf({ ...img, ...o }), { force: true });
  await fsp.rm(thumbOf(img), { force: true });
  for (let n = 1; n <= img.pages; n++) await fsp.rm(pageOf(img, n), { force: true });
  refreshPeople(batch.id);
  sendView(res, batch);
});

app.post('/api/batches/:id/analyze', (req, res) => {
  const b = batchFor(req, req.params.id);
  if (!cfg.openai.key) throw fail(400, 'Chưa có OPENAI_API_KEY trong .env');
  for (const img of db.all("SELECT * FROM images WHERE batch_id = ? AND status IN ('new', 'error')", b.id)) {
    db.run("UPDATE images SET status = 'running', error = '' WHERE id = ?", img.id);
    ai.enqueue(async () => {
      if (!db.get('SELECT 1 x FROM images WHERE id = ?', img.id)) return; // đã xoá trong lúc chờ
      try {
        const a = await ai.analyze(fileOf(img), img.ext, (model, usage) => cost.record(b, img.id, model, usage));
        db.run("UPDATE images SET status = 'done', analysis = ? WHERE id = ?", JSON.stringify(a), img.id);
        refreshPeople(b.id);
      } catch (e) { db.run("UPDATE images SET status = 'error', error = ? WHERE id = ?", e.message.slice(0, 300), img.id); }
    });
  }
  sendView(res, b);
});

// Người dùng tự khoanh vùng cắt. box theo tỷ lệ 0-1. Chữ ký thì xếp vào hồ sơ luôn, giấy khác thì cho AI đọc
app.post('/api/images/:id/crop', async (req, res) => {
  const { img, batch } = imageFor(req, req.params.id);
  if (img.ext === 'pdf') throw fail(400, 'Chưa cắt được PDF. Chụp màn hình phần cần cắt rồi tải lên');
  const box = Object.fromEntries(['x', 'y', 'w', 'h'].map((k) => [k, Number(req.body?.[k])]));
  if (!Object.values(box).every((v) => v >= 0 && v <= 1) || box.w < 0.005 || box.h < 0.005) throw fail(400, 'Vùng cắt quá nhỏ hoặc không đúng');
  const angle = Number(req.body.angle || 0);
  if (!Number.isFinite(angle) || Math.abs(angle) > 360) throw fail(400, 'Góc xoay không đúng');
  const cut = () => signature.crop(fileOf(img), box, 0, angle);
  if (req.body.kind === 'replace') {
    const png = await cut();
    const sha = crypto.createHash('sha256').update(png).digest('hex');
    if (db.get('SELECT 1 x FROM images WHERE batch_id = ? AND sha = ? AND id <> ?', batch.id, sha, img.id)) throw fail(409, 'Đợt đã có ảnh giống hệt phần cắt này');
    await fsp.writeFile(path.join(FILES, String(batch.id), `${sha}.png`), png);
    // khung chữ ký AI chỉ ra theo ảnh cũ, cắt rồi thì không còn đúng
    const a = img.analysis && { ...JSON.parse(img.analysis), signature_box: { x: 0, y: 0, w: 0, h: 0 } };
    // giữ file cũ để "Lấy lại ảnh trước khi cắt"; thả lại ảnh gốc vẫn biết là trùng nhờ orig_sha
    const history = [...JSON.parse(img.history), { sha: img.sha, ext: img.ext, size: img.size, analysis: img.analysis, orig_sha: img.orig_sha }];
    db.run("UPDATE images SET ext = 'png', sha = ?, size = ?, analysis = ?, orig_sha = COALESCE(orig_sha, ?), pages = 0, history = ? WHERE id = ?", sha, png.length, a ? JSON.stringify(a) : null, img.sha, JSON.stringify(history), img.id);
    await fsp.rm(thumbOf(img), { force: true });
    touch(batch.id);
    return res.json({ ...view(batch), newImage: img.id });
  }
  const sign = req.body.kind === 'signature';
  const id = await saveCrop(img, await cut(), sign ? SIGNATURE : null, `${sign ? 'chu_ky' : 'cat'}_${img.id}_${Date.now()}.png`);
  if (sign && hasDossiers(batch)) db.tx(() => arrange(batch));
  touch(batch.id);
  res.json({ ...view(batch), newImage: id });
});

// Bỏ lần ghi đè gần nhất: trả lại ảnh trước khi cắt
app.post('/api/images/:id/restore', async (req, res) => {
  const { img, batch } = imageFor(req, req.params.id);
  const history = JSON.parse(img.history);
  const last = history.pop();
  if (!last) throw fail(400, 'Ảnh này chưa bị ghi đè');
  const old = { ...img, ...last };
  if (!fs.existsSync(fileOf(old))) throw fail(410, 'Không còn file ảnh trước khi cắt');
  if (db.get('SELECT 1 x FROM images WHERE batch_id = ? AND sha = ? AND id <> ?', batch.id, last.sha, img.id)) throw fail(409, 'Đợt đã có ảnh khác giống hệt ảnh trước khi cắt');
  db.run('UPDATE images SET ext = ?, sha = ?, size = ?, analysis = ?, orig_sha = ?, pages = 0, history = ? WHERE id = ?', last.ext, last.sha, last.size, last.analysis, last.orig_sha, JSON.stringify(history), img.id);
  // bản đã cắt; xoay đủ vòng có thể ra file trùng 1 bản cũ, bản cũ còn dùng thì giữ
  if (img.sha !== last.sha && !history.some((o) => o.sha === img.sha)) await fsp.rm(fileOf(img), { force: true });
  await fsp.rm(thumbOf(img), { force: true });
  touch(batch.id);
  sendView(res, batch);
});

// Sửa loại giấy / chủ giấy rồi xếp lại
app.patch('/api/images/:id', (req, res) => {
  const { img, batch } = imageFor(req, req.params.id);
  db.tx(() => {
    const before = load(batch);
    const image = before.images.find((i) => i.id === img.id);
    const o = { ...image.override };
    const { doc_type: type, person_id: person } = req.body || {};
    if (type !== undefined) { if (!N.DOC_LABEL[type]) throw fail(400, 'Loại giấy không đúng'); o.doc_type = type; }
    if (person !== undefined) {
      if (person && !before.people.some((p) => p.id === person)) throw fail(400, 'Không có người này');
      o.person_id = person;
    }
    db.run('UPDATE images SET override = ? WHERE id = ?', JSON.stringify(o), img.id);
    if (image.analysis) {
      const base = { batch, imageId: img.id, context: mistakes.context(batch, before.setup, null, image) };
      const cause = image.analysis.confidence === 'low' ? 'unclear' : 'ai_read';
      if (type && type !== image.analysis.doc_type) mistakes.record({ ...base, ref: `type:${img.id}`, kind: 'doc', cause, wrong: N.label(image.analysis.doc_type), fixed: N.label(type), analysis: `AI tóm tắt: "${image.analysis.summary}". Cần bổ sung dấu hiệu phân biệt 2 loại giấy này.` });
      else if (type) mistakes.forget(`type:${img.id}`);
      const autoOwner = people.ownersOf([...before.images.filter((i) => i.id !== img.id), { ...image, override: { ...o, person_id: '' } }], before.people)[img.id];
      if (person && person !== autoOwner) mistakes.record({ ...base, ref: `owner:${img.id}`, kind: 'owner', cause, wrong: N.nameOf(before.people, autoOwner), fixed: N.nameOf(before.people, person), analysis: 'Hệ thống gán giấy cho sai người, hoặc giấy không ghi tên.' });
      else if (person !== undefined) mistakes.forget(`owner:${img.id}`);
    }
    refreshPeople(batch.id);
    if (hasDossiers(batch)) arrange(batch);
  });
  sendView(res, batch);
});

// ---------- Xác nhận người, quan hệ, loại visa -> tạo hồ sơ ----------
const REL_NAME = { vo_chong: 'vợ / chồng', bo: 'bố', me: 'mẹ', con: 'con', khac: 'quan hệ khác', '': 'không liên quan' };
app.post('/api/batches/:id/people', (req, res) => {
  const b = batchFor(req, req.params.id);
  const list = JSON.parse(b.people);
  const id = `p${Math.max(0, ...list.map((p) => num(p.id.slice(1)))) + 1}`;
  list.push({ id, manual: true, name: 'NGƯỜI MỚI', han: '', dob: '', sex: '', nationality: '', mentions: [], passports: [], addresses: [], roles: [] });
  db.run('UPDATE batches SET people = ? WHERE id = ?', JSON.stringify(list), b.id);
  sendView(res, b);
});
app.post('/api/batches/:id/setup', async (req, res) => {
  await cutSignatures(batchFor(req, req.params.id), req.body || {});
  const b = batchFor(req, req.params.id); // đọc lại vì có thể đã đổi trong lúc cắt
  const x = req.body || {};
  db.tx(() => {
    const prev = load(b);
    const { auto, images } = prev;
    const ppl = JSON.parse(b.people);
    const ids = ppl.map((p) => p.id);
    const pick = (a) => [...new Set(Array.isArray(a) ? a : [])].filter((id) => ids.includes(id));
    const some = (id) => (ids.includes(id) ? id : '');
    if (!VISAS.includes(x.visa)) throw fail(400, 'Chưa chọn loại visa');
    const setup = {
      visa: x.visa, region: x.region === 'north' ? 'north' : 'south', source: String(x.source || '').trim().slice(0, 60), days: Math.max(0, Math.min(999, Math.round(num(x.days)))),
      applicants: pick(x.applicants), inviter: some(x.inviter), travelling: pick(x.travelling), payer: some(x.payer), owner: !!x.owner, followers: pick(x.followers), rel: {},
    };
    if (!setup.applicants.length) throw fail(400, 'Chưa chọn người xin visa');
    if (['Q1', 'Q2', 'S2'].includes(setup.visa) && !setup.inviter) throw fail(400, 'Chưa chọn người mời');
    if (setup.applicants.includes(setup.inviter)) throw fail(400, 'Người mời không thể là người xin visa');
    for (const a of setup.applicants) {
      setup.rel[a] = {};
      for (const o of ids) if (o !== a) {
        const r = x.rel?.[a]?.[o];
        setup.rel[a][o] = Object.hasOwn(REL_NAME, r) ? r : '';
      }
    }
    const ctx = { batch: b.name, folder: '', visa: setup.visa, region: setup.region, inviter: '', file: '' };
    // sửa tên, ngày sinh, giới tính
    for (const p of ppl) {
      const e = x.people?.[p.id];
      if (!e) continue;
      const next = { name: String(e.name || '').trim().slice(0, 80).toUpperCase(), dob: /^\d{4}(-\d\d-\d\d)?$/.test(e.dob || '') ? e.dob : '', sex: ['M', 'F'].includes(e.sex) ? e.sex : '' };
      for (const k of ['name', 'dob', 'sex']) {
        if (next[k] === (p[k] || '')) continue;
        if (!p.manual) {
          mistakes.record({ ref: `person:${b.id}:${p.id}:${k}`, batch: b, kind: 'person', cause: 'ai_read', wrong: p[k] || '(trống)', fixed: next[k] || '(trống)', analysis: `Sửa ${{ name: 'họ tên', dob: 'ngày sinh', sex: 'giới tính' }[k]} của ${p.name || p.han}.`, context: ctx });
          p.edit = { ...p.edit, [k]: next[k] };
        }
        p[k] = next[k];
      }
    }
    // sửa quan hệ mà hệ thống đã suy ra
    if (images.some((i) => i.analysis)) for (const a of setup.applicants) for (const [o, r] of Object.entries(setup.rel[a])) {
      const was = auto.rel[a]?.[o] || '';
      const ref = `rel:${b.id}:${a}:${o}`;
      if (r === was || ppl.find((p) => p.id === a).manual || ppl.find((p) => p.id === o).manual) { mistakes.forget(ref); continue; }
      mistakes.record({ ref, batch: b, kind: 'relation', cause: 'relation', wrong: REL_NAME[was], fixed: REL_NAME[r], analysis: `${N.nameOf(ppl, o)} là gì của ${N.nameOf(ppl, a)}. ${was ? 'Giấy tờ ghi khác, hoặc AI đọc sai vai trò.' : 'Không có giấy nào ghi quan hệ này.'}`, context: ctx });
    }
    db.run('UPDATE batches SET setup = ?, people = ? WHERE id = ?', JSON.stringify(setup), JSON.stringify(ppl), b.id);
    arrange(b, prev);
  });
  sendView(res, b);
});

// ---------- Hồ sơ và file ----------
app.patch('/api/dossiers/:id', (req, res) => {
  const { d, batch } = dossierFor(req, req.params.id);
  const { folder, ignore, unignore } = req.body || {};
  if (folder !== undefined) {
    const f = N.cleanFolder(folder);
    if (!f) throw fail(400, 'Tên thư mục không được trống');
    if (db.get('SELECT 1 x FROM dossiers WHERE folder = ? AND id <> ?', f, d.id)) throw fail(409, 'Đã có hồ sơ khác dùng tên thư mục này');
    db.run('UPDATE dossiers SET folder = ? WHERE id = ?', f, d.id);
  }
  const ig = new Set(JSON.parse(d.ignored));
  if (ignore) ig.add(String(ignore).slice(0, 400));
  if (unignore) ig.delete(String(unignore));
  db.run('UPDATE dossiers SET ignored = ? WHERE id = ?', JSON.stringify([...ig]), d.id);
  touch(batch.id);
  sendView(res, batch);
});

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i; // Windows không cho đặt các tên này
function setStem(batch, setup, d, item, stem, image) {
  const slot = N.slotOfStem(stem);
  db.run('UPDATE items SET stem = ?, slot = ?, locked = ? WHERE id = ?', stem, slot, Number(stem !== item.suggested), item.id);
  mistakes.fromItem(batch, setup, d, { ...item, stem, slot }, image);
}
// Ô info chỉ nhận PDF: ảnh thì tạo thêm bản PDF, ảnh gốc giữ nguyên. Trả về id bản PDF
async function infoPdf(batch, imageId) {
  const img = db.get('SELECT * FROM images WHERE id = ? AND batch_id = ?', num(imageId), batch.id);
  if (!img || img.ext === 'pdf') return imageId;
  const made = db.get("SELECT id FROM images WHERE source = ? AND ext = 'pdf'", img.id);
  if (made) return made.id;
  const pdf = await convert.imageToPdf(fileOf(img));
  const sha = crypto.createHash('sha256').update(pdf).digest('hex');
  await fsp.writeFile(path.join(FILES, String(batch.id), `${sha}.pdf`), pdf);
  db.run("INSERT INTO images (batch_id, orig_name, ext, size, sha, ts, status, override, source) VALUES (?, ?, 'pdf', ?, ?, ?, 'done', ?, ?) ON CONFLICT DO NOTHING", batch.id, img.orig_name, pdf.length, sha, img.ts, INFO, img.id);
  return db.get('SELECT id FROM images WHERE batch_id = ? AND sha = ?', batch.id, sha).id;
}
const toInfo = (b) => b.slot === 'info' || (!b.slot && !!String(b.stem || '').trim() && N.slotOfStem(slug(b.stem)) === 'info');
app.post('/api/dossiers/:id/items', async (req, res) => {
  const { d, batch } = dossierFor(req, req.params.id);
  const { slot, stem } = req.body || {};
  const imageId = toInfo({ slot, stem }) ? await infoPdf(batch, req.body.imageId) : req.body?.imageId;
  db.tx(() => {
    const { images, setup } = load(batch);
    const image = images.find((i) => i.id === num(imageId));
    if (!image) throw fail(400, 'Không có ảnh này trong đợt');
    const used = activeItems(d.id).map((i) => i.stem);
    const name = stem ? slug(stem) : N.nextStem(checkSlot(setup, slot), used, image.orig_name);
    if (used.some((u) => u.toLowerCase() === name.toLowerCase())) throw fail(409, `Đã có file tên ${name}`);
    // thêm lại đúng file đã bỏ: khôi phục
    const back = db.all('SELECT * FROM items WHERE dossier_id = ? AND image_id = ? AND removed = 1', d.id, image.id).find((i) => i.slot === N.slotOfStem(name));
    const id = back ? back.id : Number(db.run("INSERT INTO items (dossier_id, image_id, slot, stem, reason, locked) VALUES (?, ?, ?, ?, 'Bạn tự thêm', 1)", d.id, image.id, N.slotOfStem(name), name).lastInsertRowid);
    if (back) db.run('UPDATE items SET removed = 0 WHERE id = ?', id);
    setStem(batch, setup, d, db.get('SELECT * FROM items WHERE id = ?', id), name, image);
    renumber(d.id);
    touch(batch.id);
  });
  sendView(res, batch);
});
function checkSlot(setup, slot) {
  if (!N.slotsFor(setup.visa, setup.region).some((s) => s.slot === slot)) throw fail(400, 'Ô này không dùng cho loại visa đang chọn');
  return slot;
}
// { stem } gõ tên | { slot } kéo sang ô khác | { reset } về gợi ý. swap = đổi chỗ khi trùng tên
app.patch('/api/items/:id', async (req, res) => {
  const b = req.body || {};
  const first = itemFor(req, req.params.id);
  const pdfId = toInfo(b) ? await infoPdf(first.batch, first.item.image_id) : 0;
  const { item, d, batch } = itemFor(req, req.params.id); // đọc lại vì có thể đã đổi trong lúc chuyển PDF
  if (item.removed) throw fail(409, 'File này đã bị bỏ ra');
  db.tx(() => {
    const { images, setup } = load(batch);
    const img = (id) => images.find((i) => i.id === id);
    const others = activeItems(d.id).filter((i) => i.id !== item.id);
    if (b.reset && !item.suggested) throw fail(400, 'File này bạn tự thêm, không có tên gợi ý');
    if (!b.reset && !b.slot && !String(b.stem || '').trim()) throw fail(400, 'Tên không được trống');
    const stem = b.reset ? item.suggested : b.slot ? N.nextStem(checkSlot(setup, b.slot), others.map((i) => i.stem), img(item.image_id).orig_name) : slug(b.stem).slice(0, 180);
    if (RESERVED.test(stem)) throw fail(400, `Windows không cho đặt tên "${stem}"`);
    const dup = others.find((i) => i.stem.toLowerCase() === stem.toLowerCase());
    if (dup && !b.swap) throw Object.assign(fail(409, `Đã có file tên ${dup.stem}`), { data: { duplicate: dup.id, stem } });
    setStem(batch, setup, d, item, stem, img(item.image_id));
    if (pdfId) db.run('UPDATE items SET image_id = ? WHERE id = ?', pdfId, item.id);
    else if (item.slot === 'info') { // rời ô info (hoặc hoàn tác): trả lại ảnh gốc thay cho bản PDF tự tạo
      const src = img(item.image_id)?.source;
      if (src && img(src)) db.run('UPDATE items SET image_id = ? WHERE id = ?', src, item.id);
    }
    if (dup) setStem(batch, setup, d, dup, item.stem, img(dup.image_id));
    if (b.slot) renumber(d.id); // chuyển ô: ô cũ hụt 1 số
    touch(batch.id);
  });
  sendView(res, batch);
});
function dropItem(batch, d, item) {
  const { images, setup } = load(batch);
  const image = images.find((i) => i.id === item.image_id);
  mistakes.fromItem(batch, setup, d, { ...item, removed: 1 }, image);
  if (item.suggested) db.run('UPDATE items SET removed = 1 WHERE id = ?', item.id);
  else db.run('DELETE FROM items WHERE id = ?', item.id);
  renumber(d.id);
}
app.delete('/api/items/:id', (req, res) => {
  const { item, d, batch } = itemFor(req, req.params.id);
  db.tx(() => {
    dropItem(batch, d, item);
    touch(batch.id);
  });
  sendView(res, batch);
});
// Đánh số lại 1, 2, 3… từng ô, giữ thứ tự cũ. Không tính là sửa lỗi. Tự chạy sau mỗi lần thêm / bỏ / chuyển ô
function renumber(dossierId) {
  const by = {};
  for (const i of activeItems(dossierId)) if (i.slot !== 'basic' && N.slotOfStem(i.stem) === i.slot) (by[i.slot] = by[i.slot] || []).push(i);
  for (const [slot, list] of Object.entries(by)) {
    list.sort((a, b) => N.numberOf(a.stem) - N.numberOf(b.stem) || a.id - b.id).forEach((i, n) => {
      const stem = N.stemFor(slot, n + 1, !/_goc$/i.test(i.stem));
      if (stem === i.stem) return;
      db.run('UPDATE items SET stem = ?, suggested = ? WHERE id = ?', stem, i.locked ? i.suggested : stem, i.id);
    });
  }
}
// Kéo thả đổi thứ tự trong 1 ô: ids = id các file theo thứ tự mới. File tên tự đặt (không theo mẫu ô_số) giữ nguyên tên
app.post('/api/dossiers/:id/order', (req, res) => {
  const { d, batch } = dossierFor(req, req.params.id);
  const { slot } = req.body || {};
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(num);
  db.tx(() => {
    const { images, setup } = load(batch);
    const list = activeItems(d.id).filter((i) => i.slot === slot);
    if (!slot || slot === 'basic' || ids.length !== list.length || !list.every((i) => ids.includes(i.id))) throw fail(400, 'Danh sách file không khớp với ô, tải lại trang rồi thử lại');
    ids.map((id) => list.find((i) => i.id === id)).filter((i) => N.slotOfStem(i.stem) === slot).forEach((i, n) => {
      const stem = N.stemFor(slot, n + 1, !/_goc$/i.test(i.stem));
      if (stem !== i.stem) setStem(batch, setup, d, i, stem, images.find((x) => x.id === i.image_id));
    });
    touch(batch.id);
  });
  sendView(res, batch);
});
app.post('/api/dossiers/:id/renumber', (req, res) => {
  const { d, batch } = dossierFor(req, req.params.id);
  db.tx(() => { renumber(d.id); touch(batch.id); });
  sendView(res, batch);
});

// ---------- Tải ZIP (ảnh đã nén sẵn nên chỉ đóng gói, không nén lại) ----------
app.get('/api/dossiers/:id/zip', async (req, res) => {
  const { d } = dossierFor(req, req.params.id);
  const body = [];
  const dir = [];
  let at = 0;
  const items = activeItems(d.id);
  for (const i of items) {
    const data = await fsp.readFile(fileOf(i));
    const name = Buffer.from(`${d.folder}/${i.stem}.${i.ext}`);
    const h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(0x21, 8);
    h.writeUInt32LE(zlib.crc32(data), 10); h.writeUInt32LE(data.length, 14); h.writeUInt32LE(data.length, 18); h.writeUInt16LE(name.length, 22);
    body.push(Buffer.from('PK\x03\x04', 'latin1'), h, name, data);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    dir.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), h, tail, name);
    at += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(dir);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(items.length, 8); end.writeUInt16LE(items.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(at, 16);
  res.attachment(`${d.folder}.zip`).type('application/zip').send(Buffer.concat([...body, cd, end]));
});

// ---------- R2 ----------
const keyOf = (d, i) => `${r2.folderKey(d.folder)}${i.stem}.${i.ext}`;
function blockers(items) {
  const seen = new Set();
  const out = [];
  if (!items.length) out.push('Hồ sơ chưa có file nào');
  for (const i of items) {
    const k = i.stem.toLowerCase();
    if (seen.has(k)) out.push(`Trùng tên ${i.stem}`);
    seen.add(k);
  }
  return out;
}
app.get('/api/dossiers/:id/push-plan', async (req, res) => {
  const { d, batch } = dossierFor(req, req.params.id);
  const bucket = bucketFor(batch);
  const items = activeItems(d.id);
  const remote = new Set(await r2.list(bucket, r2.folderKey(d.folder)));
  // file đã đẩy nhưng ai đó xoá trên R2: quên đi để đẩy lại
  for (const o of db.all('SELECT key FROM r2_objects WHERE dossier_id = ?', d.id)) {
    if (o.key.startsWith(r2.folderKey(d.folder)) && !remote.has(o.key)) db.run('DELETE FROM r2_objects WHERE key = ?', o.key);
  }
  const ours = new Map(db.all('SELECT key, sha FROM r2_objects WHERE dossier_id = ?', d.id).map((o) => [o.key, o.sha]));
  const want = new Set(items.map((i) => keyOf(d, i)));
  const short = (k) => k.split('/').pop();
  const todo = items.filter((i) => ours.get(keyOf(d, i)) !== i.sha);
  res.json({
    path: r2.folderKey(d.folder), bucket, house: HOUSES.find((x) => x.id === batch.house)?.name || '', blockers: blockers(items), push: todo.map((i) => i.id),
    add: todo.filter((i) => !remote.has(keyOf(d, i))).map((i) => `${i.stem}.${i.ext}`),
    overwrite: todo.filter((i) => remote.has(keyOf(d, i))).map((i) => `${i.stem}.${i.ext}`),
    remove: [...ours.keys()].filter((k) => !want.has(k)).map((k) => k.replace(r2.folderKey(d.folder), '')),
    foreign: [...remote].filter((k) => !ours.has(k) && !want.has(k)).map(short),
  });
});
app.post('/api/items/:id/push', async (req, res) => {
  const { item, d, batch } = itemFor(req, req.params.id);
  const bucket = bucketFor(batch);
  const items = activeItems(d.id);
  const i = items.find((x) => x.id === item.id);
  if (!i) throw fail(409, 'File này đã bị bỏ ra');
  const stop = blockers(items);
  if (stop.length) throw fail(409, stop.join('. '));
  const key = keyOf(d, i);
  await r2.put(bucket, key, fileOf(i), i.ext);
  db.run('INSERT INTO r2_objects (key, dossier_id, sha, pushed) VALUES (?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET dossier_id = excluded.dossier_id, sha = excluded.sha, pushed = excluded.pushed', key, d.id, i.sha, Date.now());
  res.json({ ok: true, key });
});
// Chỉ xoá tên cũ khi mọi file mới đã lên đủ, và chỉ xoá file do công cụ này đẩy
app.post('/api/dossiers/:id/push-finish', async (req, res) => {
  const { d, batch } = dossierFor(req, req.params.id);
  const bucket = bucketFor(batch);
  const items = activeItems(d.id);
  const ours = new Map(db.all('SELECT key, sha FROM r2_objects WHERE dossier_id = ?', d.id).map((o) => [o.key, o.sha]));
  const want = new Set(items.map((i) => keyOf(d, i)));
  if (!items.length || items.some((i) => ours.get(keyOf(d, i)) !== i.sha)) throw fail(409, 'Còn file chưa lên R2, chưa xoá tên cũ');
  for (const k of ours.keys()) if (!want.has(k)) { await r2.del(bucket, k); db.run('DELETE FROM r2_objects WHERE key = ?', k); }
  mistakes.commit(batch.id, d.id); // hồ sơ đã chốt: lúc này mới ghi lịch sử sai, so với gợi ý ban đầu
  touch(batch.id);
  sendView(res, batch);
});

// ---------- R2: xem và sửa hồ sơ đã đẩy ----------
// name = tên file trong thư mục hồ sơ, không cho đi ra ngoài thư mục
function r2File(d, name) {
  const n = String(name || '');
  if (!n || n.includes('/') || n.includes('\\') || n === '.' || n === '..') throw fail(400, 'Tên file không hợp lệ');
  return `${r2.folderKey(d.folder)}${n}`;
}
// Những gì đang thật sự nằm trên R2, so với hồ sơ
app.get('/api/dossiers/:id/r2', async (req, res) => {
  const { d, batch } = dossierFor(req, req.params.id);
  const bucket = bucketFor(batch);
  const dir = r2.folderKey(d.folder);
  const objs = await r2.objects(bucket, dir);
  const items = activeItems(d.id);
  const byKey = new Map(items.map((i) => [keyOf(d, i), i]));
  const ours = new Map(db.all('SELECT key, sha FROM r2_objects WHERE dossier_id = ?', d.id).map((o) => [o.key, o.sha]));
  const there = new Set(objs.map((o) => o.key));
  res.json({
    bucket, path: dir, house: HOUSES.find((x) => x.id === batch.house)?.name || '',
    // synced = giống hồ sơ; changed = hồ sơ có bản mới hơn; old = tên cũ công cụ đã đẩy, hồ sơ không còn; foreign = không do hồ sơ này đẩy
    files: objs.map((o) => {
      const i = byKey.get(o.key);
      return { name: o.key.slice(dir.length), size: o.size, modified: o.modified, itemId: i?.id || 0, imageId: i?.image_id || 0,
        state: i ? (ours.get(o.key) === i.sha ? 'synced' : 'changed') : ours.has(o.key) ? 'old' : 'foreign' };
    }).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
    missing: items.filter((i) => !there.has(keyOf(d, i))).map((i) => ({ itemId: i.id, imageId: i.image_id, name: `${i.stem}.${i.ext}` })),
  });
});
app.get('/api/dossiers/:id/r2/file', async (req, res) => {
  const { d, batch } = dossierFor(req, req.params.id);
  const key = r2File(d, req.query.name);
  const o = await r2.get(bucketFor(batch), key);
  const ext = key.split('.').pop().toLowerCase();
  res.set('Cache-Control', 'no-store').type(r2.MIME[ext] || o.ContentType || 'application/octet-stream');
  res.send(Buffer.from(await o.Body.transformToByteArray()));
});
// Xoá 1 file trên R2. File đang thuộc hồ sơ thì bỏ luôn khỏi hồ sơ, để lần đẩy sau không đẩy lại
app.delete('/api/dossiers/:id/r2/file', async (req, res) => {
  const { d, batch } = dossierFor(req, req.params.id);
  const key = r2File(d, req.query.name);
  await r2.del(bucketFor(batch), key);
  db.tx(() => {
    db.run('DELETE FROM r2_objects WHERE key = ?', key);
    const item = activeItems(d.id).find((i) => keyOf(d, i) === key);
    if (item) dropItem(batch, d, item);
    touch(batch.id);
  });
  sendView(res, batch);
});
// Xoá cả hồ sơ trên R2. all = xoá cả file không do công cụ đẩy. Hồ sơ trong công cụ giữ nguyên, đẩy lại được
async function wipeR2(batch, d, all) {
  const bucket = bucketFor(batch);
  const keys = new Set(db.all('SELECT key FROM r2_objects WHERE dossier_id = ?', d.id).map((o) => o.key));
  if (all) for (const k of await r2.list(bucket, r2.folderKey(d.folder))) keys.add(k);
  for (const k of keys) { await r2.del(bucket, k); db.run('DELETE FROM r2_objects WHERE key = ?', k); }
  return keys.size;
}
app.delete('/api/dossiers/:id/r2', async (req, res) => {
  const { d, batch } = dossierFor(req, req.params.id);
  await wipeR2(batch, d, req.query.all === '1');
  touch(batch.id);
  sendView(res, batch);
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Không có địa chỉ này' }));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status || 500;
  if (status >= 500 && status !== 502) console.error(err);
  res.status(status).json({ error: status === 500 ? 'Máy chủ gặp lỗi. Xem chi tiết ở cửa sổ chạy server' : err.message, ...err.data });
});

async function start() {
  await auth.bootstrap();
  // cách gộp người có thể đã đổi theo bản mới: tính lại cho các đợt cũ, giữ nguyên phần người dùng đã sửa
  for (const b of db.all('SELECT id, people FROM batches')) db.run('UPDATE batches SET people = ? WHERE id = ?', JSON.stringify(people.buildPeople(imagesOf(b.id), JSON.parse(b.people))), b.id);
  return new Promise((ok, no) => {
    const s = app.listen(cfg.port, cfg.host, (e) => {
      if (e) return no(e);
      console.log(`Đang chạy: http://${cfg.host === '0.0.0.0' ? 'localhost' : cfg.host}:${s.address().port}`);
      if (!cfg.openai.key) console.log('Chưa có OPENAI_API_KEY: vẫn xếp giấy bằng tay được, chưa có AI.');
      if (r2.missing().length) console.log(`Chưa đẩy được R2, thiếu: ${r2.missing().join(', ')}`);
      console.log(HOUSES.length ? `Nhà: ${cfg.r2.houses.map((x) => `${x.name} (${x.key})`).join(', ')}` : 'Chưa có nhà nào (R2_BUCKET_<TÊN> trong .env). Đang dùng R2_BUCKET chung.');
      ok(s);
    });
  });
}
if (require.main === module) start().catch((e) => { console.error(e.code === 'EADDRINUSE' ? `Cổng ${cfg.port} đang có chương trình khác dùng. Đổi PORT trong .env` : e); process.exit(1); });
module.exports = { start };
