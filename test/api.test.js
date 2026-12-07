'use strict';
// Chạy server thật với GPT giả và R2 giả, đi hết luồng: đăng nhập -> tải ảnh -> AI -> xếp -> sửa tên -> đẩy R2.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const sharp = require('sharp');
const { DOCS, images } = require('./fixtures.js');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'visa-'));
const listen = (fn) => new Promise((ok) => { const s = http.createServer(fn).listen(0, '127.0.0.1', () => ok(s)); });
const bodyOf = async (req) => { const c = []; for await (const x of req) c.push(x); return Buffer.concat(c); };
const KEYS = Object.keys(DOCS);
const bucket = new Map();
let failPut = '';
let base; let server; let gpt; let s3;
// mật khẩu / khoá giả sinh ngẫu nhiên mỗi lần chạy, không để chuỗi cứng trong mã
const rnd = () => crypto.randomBytes(12).toString('hex');
const BOSS_PW = rnd(); const STAFF_PW = rnd(); const AI_KEY = rnd();

// mỗi giấy là 1 ảnh một màu; GPT giả nhận ra giấy nhờ màu
const color = (n) => ({ r: 40 + (n % 5) * 45, g: 40 + Math.floor(n / 5) * 45, b: 120 });

test.before(async () => {
  gpt = await listen(async (req, res) => {
    const b = JSON.parse(await bodyOf(req));
    assert.equal(b.store, false);
    assert.equal(req.headers.authorization, `Bearer ${AI_KEY}`);
    const raw = Buffer.from(b.input[0].content[0].image_url.split(',')[1], 'base64');
    const [r, g] = await sharp(raw).raw().toBuffer();
    const n = Math.round((r - 40) / 45) + 5 * Math.round((g - 40) / 45);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ usage: { input_tokens: 3000, input_tokens_details: { cached_tokens: 1000, cache_write_tokens: 500 }, output_tokens: 400 }, output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ ...DOCS[KEYS[n]], signature_clear: !!DOCS[KEYS[n]].signature_clear }) }] }] }));
  });
  s3 = await listen(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    const key = decodeURIComponent(u.pathname.replace(/^\/bk\/?/, ''));
    const b = await bodyOf(req);
    if (req.method === 'PUT') {
      if (failPut && key.endsWith(failPut)) { res.statusCode = 403; return res.end('<Error><Code>AccessDenied</Code></Error>'); }
      bucket.set(key, b); return res.end();
    }
    if (req.method === 'DELETE') { bucket.delete(key); res.statusCode = 204; return res.end(); }
    if (!u.searchParams.has('list-type')) { // GetObject
      if (!bucket.has(key)) { res.statusCode = 404; return res.end('<Error><Code>NoSuchKey</Code></Error>'); }
      return res.end(bucket.get(key));
    }
    const p = u.searchParams.get('prefix');
    res.setHeader('content-type', 'application/xml');
    res.end(`<ListBucketResult><IsTruncated>false</IsTruncated>${[...bucket.keys()].filter((k) => k.startsWith(p)).map((k) => `<Contents><Key>${k}</Key><Size>${bucket.get(k).length}</Size></Contents>`).join('')}</ListBucketResult>`);
  });
  Object.assign(process.env, {
    NO_DOTENV: '1', PORT: '0', HOST: '127.0.0.1', DATA_DIR: tmp, ADMIN_USER: 'sep', ADMIN_PASSWORD: BOSS_PW,
    OPENAI_API_KEY: AI_KEY, OPENAI_MODEL: 'gpt-6-luna', USD_VND: '25000', OPENAI_BASE_URL: `http://127.0.0.1:${gpt.address().port}`,
    R2_ENDPOINT: `http://127.0.0.1:${s3.address().port}`, R2_ACCESS_KEY_ID: 'a', R2_SECRET_ACCESS_KEY: 'b', R2_BUCKET: '', R2_BUCKET_PHONG: 'bk', R2_BUCKET_HAI: 'bk-hai', R2_PREFIX: 'ho-so',
  });
  server = await require('../server/index.js').start();
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
  for (const s of [server, gpt, s3]) { s.closeAllConnections(); s.close(); }
  require('../server/db.js').close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

function client() {
  let cookie = '';
  const call = async (method, url, body, want = 200) => {
    const raw = Buffer.isBuffer(body);
    const r = await fetch(base + url, { method, headers: { 'x-app': '1', cookie, ...(body ? { 'content-type': raw ? 'application/octet-stream' : 'application/json' } : {}) }, body: raw ? body : body && JSON.stringify(body) });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    const buf = Buffer.from(await r.arrayBuffer());
    assert.equal(r.status, want, `${method} ${url}: ${buf.toString().slice(0, 300)}`);
    return /json/.test(r.headers.get('content-type')) ? JSON.parse(buf) : buf;
  };
  return { login: (username, password, want) => call('POST', '/api/login', { username, password }, want), get: (u, w) => call('GET', u, null, w), post: (u, b, w) => call('POST', u, b || {}, w), patch: (u, b, w) => call('PATCH', u, b, w), del: (u, w) => call('DELETE', u, null, w) };
}

const boss = client(); const an = client(); const binh = client();
let B; let V;
const dossier = (title) => V.dossiers.find((d) => d.title === title);
const file = (title, stem) => dossier(title).items.find((i) => i.stem === stem);
const ME = 'TRAN THI LAN'; const CON = 'WANG GIA AN';
// lỗi sai đang sửa dở: nháp, chưa hiện ở trang lịch sử sai
const pending = () => require('../server/db.js').all("SELECT kind, cause, wrong, fixed FROM mistakes WHERE status = 'draft'");
async function push(c, id) {
  const plan = await c.get(`/api/dossiers/${id}/push-plan`);
  for (const i of plan.push) await c.post(`/api/items/${i}/push`);
  V = await c.post(`/api/dossiers/${id}/push-finish`);
  return plan;
}

test('đăng nhập, tạo nhân viên', async () => {
  await an.get('/api/batches', 401);
  await boss.login('sep', 'sai', 401);
  await boss.login('sep', BOSS_PW);
  for (const u of ['an', 'binh']) await boss.post('/api/users', { username: `${u}.nv`, name: u, password: STAFF_PW });
  await an.login('an.nv', STAFF_PW); await binh.login('binh.nv', STAFF_PW);
  await an.get('/api/users', 403);
  await an.post('/api/users', { username: 'x.hack', password: STAFF_PW, role: 'admin' }, 403);
  const me = await boss.get('/api/me');
  await boss.patch(`/api/users/${me.id}`, { role: 'staff' }, 400);
  assert.equal((await fetch(`${base}/api/logout`, { method: 'POST' })).status, 403);
});

test('tải ảnh, bỏ ảnh trùng, chặn file lạ, AI đọc', async () => {
  B = (await an.post('/api/batches', { name: 'Đợt thử' })).id;
  await an.patch(`/api/batches/${B}`, { house: 'khong_co' }, 400);
  await an.patch(`/api/batches/${B}`, { house: 'phong' });
  for (const [n, i] of images().entries()) {
    const b = await sharp({ create: { width: 60, height: 40, channels: 3, background: color(n) } }).png().toBuffer();
    const url = `/api/batches/${B}/images?name=${encodeURIComponent(i.orig_name.replace('.jpg', '.png'))}`;
    assert.equal((await an.post(url, b)).duplicate, false);
    if (!n) assert.equal((await an.post(url, b)).duplicate, true);
  }
  await an.post(`/api/batches/${B}/images?name=a.jpg`, Buffer.from('<html><script>alert(1)</script></html>'), 415);
  await an.post(`/api/batches/${B}/analyze`);
  for (let t = 0; t < 100; t++) { V = await an.get(`/api/batches/${B}`); if (!V.images.some((i) => i.status === 'running')) break; await new Promise((r) => setTimeout(r, 50)); }
  assert.deepEqual([...new Set(V.images.map((i) => i.status))], ['done']);
  assert.equal(V.people.length, 4);
});

test('phân quyền: nhân viên khác không xem được gì, admin xem được', async () => {
  const id = V.images[0].id;
  for (const u of [`/api/batches/${B}`, `/api/images/${id}/file`, `/api/images/${id}/thumb`]) { await binh.get(u, 404); await boss.get(u); }
  assert.equal((await binh.get('/api/batches')).length, 0);
  assert.equal((await boss.get('/api/batches')).length, 1);
  await binh.del(`/api/batches/${B}`, 404);
  await binh.post(`/api/batches/${B}/analyze`, {}, 404);
});

test('phí AI: đúng số token x giá, đúng quyền', async () => {
  const one = (1500 * 0.10 + 1000 * 0.01 + 500 * 0.125 + 400 * 0.50) / 1e6;
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} khác ${b}`);
  const c = (await an.get('/api/batches'))[0].cost;
  assert.deepEqual([c.calls, c.unpriced, c.before], [KEYS.length, 0, 0]);
  near(c.usd, one * KEYS.length);
  near(c.vnd, one * KEYS.length * 25000);
  near((await boss.get('/api/costs')).month.usd, c.usd);
  assert.equal((await binh.get('/api/costs')).all.calls, 0);
});

test('tạo hồ sơ: đủ 15 và 19 file, thư mục không dấu cách', async () => {
  await an.post(`/api/batches/${B}/setup`, { ...V.setup, visa: 'ZZ' }, 400);
  V = await an.post(`/api/batches/${B}/setup`, { ...V.setup, source: 'Bé Giàu' });
  assert.equal(dossier(ME).items.length, 15);
  assert.equal(dossier(CON).items.length, 19);
  assert.equal(dossier(CON).folder, 'Be_Giau-WANG_GIA_AN-Q2-60N');
  assert.ok(dossier(CON).warnings.some((w) => /E03000002/.test(w.msg)));
  await binh.patch(`/api/items/${file(ME, 'qcm_1').id}`, { stem: 'x' }, 404);
  await binh.get(`/api/dossiers/${dossier(ME).id}/zip`, 404);
  assert.equal((await an.get('/api/mistakes')).list.length, 0);
  V = await an.post(`/api/batches/${B}/setup`, { ...V.setup, days: 30 });
  assert.equal(dossier(CON).folder, 'Be_Giau-WANG_GIA_AN-Q2-30N');
});

test('sửa tên: bỏ dấu, trùng tên, đổi chỗ, về gợi ý, ghi lịch sử sai', async () => {
  const id = file(CON, 'qkhac_4').id;
  V = await an.patch(`/api/items/${id}`, { stem: 'giấy khác' });
  assert.ok(file(CON, 'giay_khac').locked);
  const dup = await an.patch(`/api/items/${id}`, { stem: 'QCM_1' }, 409);
  assert.equal(dup.duplicate, file(CON, 'qcm_1').id);
  V = await an.patch(`/api/items/${id}`, { reset: true });
  assert.equal(pending().length, 0, 'sửa về như gợi ý thì không còn là lỗi');
  V = await an.patch(`/api/items/${id}`, { stem: 'qkhac_1', swap: true });
  assert.deepEqual(pending().map((x) => [x.kind, x.cause, x.wrong, x.fixed]).sort(), [['name', 'order', 'qkhac_1', 'qkhac_4'], ['name', 'order', 'qkhac_4', 'qkhac_1']]);
  assert.equal((await an.get('/api/mistakes')).list.length, 0, 'chưa đẩy R2 thì chưa ghi');
  // bỏ 1 file, thêm 1 file
  V = await an.del(`/api/items/${file(CON, 'qkhac_2').id}`);
  V = await an.post(`/api/dossiers/${dossier(ME).id}/items`, { imageId: V.images.find((i) => i.type === 'birth_cert').id, slot: 'qkhac' });
  assert.ok(file(ME, 'qkhac_1'));
  assert.deepEqual(pending().map((x) => x.kind).sort(), ['extra', 'missing', 'name', 'name']);
  // bỏ 1 file thì các số sau tự lùi lại, không để lỗ
  assert.deepEqual(dossier(CON).items.filter((i) => i.slot === 'qkhac').map((i) => i.stem), ['qkhac_1', 'qkhac_2', 'qkhac_3']);
  // xếp lại vẫn giữ phần sửa tay
  V = await an.post(`/api/batches/${B}/setup`, V.setup);
  assert.equal(file(CON, 'qkhac_1').id, id);
  assert.ok(file(ME, 'qkhac_1'));
  assert.equal(dossier(CON).items.length, 18);
  V = await an.post(`/api/dossiers/${dossier(CON).id}/renumber`);
  assert.deepEqual(dossier(CON).items.filter((i) => i.slot === 'qkhac').map((i) => i.stem), ['qkhac_1', 'qkhac_2', 'qkhac_3']);
  // kéo thả đổi thứ tự trong ô: file thứ 3 lên đầu, 2 file kia dồn xuống
  const ks = () => dossier(CON).items.filter((i) => i.slot === 'qkhac');
  const [k1, k2, k3] = ks().map((i) => i.id);
  await an.post(`/api/dossiers/${dossier(CON).id}/order`, { slot: 'qkhac', ids: [k3, k1] }, 400);
  await binh.post(`/api/dossiers/${dossier(CON).id}/order`, { slot: 'qkhac', ids: [k3, k1, k2] }, 404);
  V = await an.post(`/api/dossiers/${dossier(CON).id}/order`, { slot: 'qkhac', ids: [k3, k1, k2] });
  assert.deepEqual(ks().map((i) => [i.id, i.stem]), [[k3, 'qkhac_1'], [k1, 'qkhac_2'], [k2, 'qkhac_3']]);
  V = await an.post(`/api/dossiers/${dossier(CON).id}/order`, { slot: 'qkhac', ids: [k1, k2, k3] });
  assert.deepEqual(ks().map((i) => i.id), [k1, k2, k3]);
});

test('thư mời ký bút xanh: tự cắt chữ ký; tự khoanh vùng cắt lại', async () => {
  const id = (await an.post('/api/batches', { name: 'Thử chữ ký' })).id;
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1795" height="2560"><rect width="100%" height="100%" fill="#fff"/><g fill="#222"><rect x="200" y="300" width="900" height="20"/><rect x="200" y="1900" width="1300" height="20"/><rect x="980" y="2200" width="200" height="20"/></g><path d="M1080 2320 l60 -50 l20 70 l70 -60 l50 50" stroke="#5a62b8" stroke-width="5" fill="none"/></svg>';
  const letter = await sharp(Buffer.from(svg)).jpeg().toBuffer();
  const img = (await an.post(`/api/batches/${id}/images?name=thu.jpg`, letter)).id;
  require('../server/db.js').run("UPDATE images SET analysis = ?, status = 'done' WHERE id = ?", JSON.stringify(DOCS.thu_me), img);
  await an.patch(`/api/images/${img}`, { doc_type: 'family_invitation' });
  const v0 = await an.get(`/api/batches/${id}`);
  let v = await an.post(`/api/batches/${id}/setup`, v0.setup);
  const sig = () => v.dossiers[0].items.filter((i) => i.slot === 'qchuki');
  assert.deepEqual(sig().map((i) => i.stem), ['qchuki_goc']);
  const m = await sharp(await an.get(`/api/images/${sig()[0].imageId}/file`)).metadata();
  assert.ok(m.width > 200 && m.width < 330 && m.height > 70 && m.height < 200, `${m.width}x${m.height}`);
  await binh.post(`/api/images/${img}/crop`, { x: 0.5, y: 0.8, w: 0.3, h: 0.1, kind: 'signature' }, 404);
  await an.post(`/api/images/${img}/crop`, { x: 0.5, y: 0.8, w: 3, h: 0.1 }, 400);
  v = await an.post(`/api/images/${img}/crop`, { x: 0.5, y: 0.8, w: 0.3, h: 0.1, kind: 'signature' });
  assert.deepEqual(sig().map((i) => [i.stem, i.imageId]), [['qchuki_goc', v.newImage]], 'bản tự cắt thay bản máy cắt');
  // ghi đè: cùng id, file thành phần đã cắt, hồ sơ dùng luôn bản cắt; thả lại ảnh gốc vẫn biết là trùng
  const thu = () => v.dossiers[0].items.find((i) => i.imageId === img);
  const before = thu();
  v = await an.post(`/api/images/${img}/crop`, { x: 0, y: 0, w: 0.5, h: 0.5, kind: 'replace' });
  assert.equal(v.newImage, img);
  assert.equal(thu().ext, 'png');
  assert.equal(thu().stem, before.stem);
  const r = await sharp(await an.get(`/api/images/${img}/file`)).metadata();
  assert.ok(Math.abs(r.width - 898) < 3 && Math.abs(r.height - 1280) < 3, `${r.width}x${r.height}`);
  assert.equal((await an.post(`/api/batches/${id}/images?name=thu.jpg`, letter)).duplicate, true);
  assert.equal(v.images.find((i) => i.id === img).cropped, 1);
  // lấy lại ảnh trước khi cắt
  v = await an.post(`/api/images/${img}/restore`);
  assert.equal(thu().ext, 'jpg');
  assert.equal((await sharp(await an.get(`/api/images/${img}/file`)).metadata()).width, 1795);
  await an.post(`/api/images/${img}/restore`, {}, 400);
  // xoay 90°: cả ảnh, đổi chiều; góc lẻ thì ảnh nở ra; lấy lại được
  await an.post(`/api/images/${img}/crop`, { x: 0, y: 0, w: 1, h: 1, kind: 'replace', angle: 'x' }, 400);
  v = await an.post(`/api/images/${img}/crop`, { x: 0, y: 0, w: 1, h: 1, kind: 'replace', angle: 90 });
  const rot = await sharp(await an.get(`/api/images/${img}/file`)).metadata();
  assert.deepEqual([rot.width, rot.height], [2560, 1795]);
  v = await an.post(`/api/images/${img}/restore`);
  v = await an.post(`/api/images/${img}/crop`, { x: 0, y: 0, w: 1, h: 1, kind: 'other', angle: 10 });
  const tilt = await sharp(await an.get(`/api/images/${v.newImage}/file`)).metadata();
  assert.ok(tilt.width > 2100 && tilt.height > 2800, `${tilt.width}x${tilt.height}`);
  await an.del(`/api/batches/${id}`, 403);
  await boss.del(`/api/batches/${id}`);
});

test('ô info: đổi tên thành info.pdf, cảnh báo khi không phải PDF', async () => {
  const id = (await an.post('/api/batches', { name: 'Thử info' })).id;
  const pdf = (await an.post(`/api/batches/${id}/images?name=thong%20tin.pdf`, Buffer.from('%PDF-1.4 thu'))).id;
  const png = (await an.post(`/api/batches/${id}/images?name=a.png`, await sharp({ create: { width: 9, height: 9, channels: 3, background: '#abc' } }).png().toBuffer())).id;
  let v = await an.post(`/api/batches/${id}/people`);
  v = await an.post(`/api/batches/${id}/setup`, { ...v.setup, visa: 'M', applicants: ['p1'] });
  const d = v.dossiers[0].id;
  const warn = () => v.dossiers[0].warnings.filter((w) => w.id.startsWith('info')).length;
  v = await an.post(`/api/dossiers/${d}/items`, { imageId: pdf, slot: 'info' });
  assert.deepEqual(v.dossiers[0].items.map((i) => [i.slot, `${i.stem}.${i.ext}`]), [['info', 'info.pdf']]);
  assert.equal(warn(), 0);
  v = await an.post(`/api/dossiers/${d}/items`, { imageId: png, slot: 'info' });
  assert.deepEqual(v.dossiers[0].items.map((i) => i.ext), ['pdf', 'pdf'], 'ảnh tự chuyển thành PDF');
  assert.equal(warn(), 1, 'chỉ còn cảnh báo có 2 file info');
  assert.ok(v.images.some((i) => i.id === png), 'ảnh gốc còn nguyên');
  v = await an.del(`/api/items/${v.dossiers[0].items[1].id}`);
  v = await an.del(`/api/items/${v.dossiers[0].items[0].id}`);
  v = await an.post(`/api/dossiers/${d}/items`, { imageId: png, slot: 'tt_me' });
  v = await an.patch(`/api/items/${v.dossiers[0].items[0].id}`, { stem: 'info' });
  assert.deepEqual(v.dossiers[0].items.map((i) => `${i.stem}.${i.ext}`), ['info.pdf'], 'gõ tên info cũng chuyển');
  v = await an.patch(`/api/items/${v.dossiers[0].items[0].id}`, { slot: 'tt_me' });
  assert.deepEqual(v.dossiers[0].items.map((i) => [i.stem, i.imageId]), [['tt_me', png]], 'rời ô info thì về ảnh gốc');
  v = await an.patch(`/api/items/${v.dossiers[0].items[0].id}`, { slot: 'info' });
  const info = v.dossiers[0].items[0].imageId;
  assert.equal((await sharp(await an.get(`/api/images/${info}/thumb`)).metadata()).format, 'webp');
  assert.equal((await an.get(`/api/images/${info}/pages`)).pages, 1);
  assert.equal((await sharp(await an.get(`/api/images/${info}/page/1`)).metadata()).width, 1300);
  await an.get(`/api/images/${info}/page/2`, 404);
  for (const u of ['thumb', 'pages', 'page/1']) await binh.get(`/api/images/${info}/${u}`, 404);
  await an.get(`/api/images/${pdf}/thumb`, 422); // PDF hỏng: báo lỗi, không sập
  await an.post(`/api/batches/${id}/images?name=a.docx`, Buffer.from('PK\x03\x04 khong phai word', 'latin1'), 415);
  await an.del(`/api/batches/${id}`, 403);
  await boss.del(`/api/batches/${id}`);
});

test('lịch sử sai: chốt khi đẩy R2, ghi chú, phân quyền, xuất CSV, sửa loại giấy', async () => {
  await push(an, dossier(CON).id);
  assert.deepEqual((await an.get('/api/mistakes')).list.map((x) => x.kind).sort(), ['extra', 'name', 'name'], 'chỉ chốt lỗi của hồ sơ vừa đẩy');
  assert.deepEqual(pending().map((x) => x.kind), ['missing'], 'hồ sơ chưa đẩy vẫn là nháp');
  const one = (await an.get('/api/mistakes')).list[0];
  await binh.patch(`/api/mistakes/${one.id}`, { note: 'x' }, 404);
  assert.equal((await binh.get('/api/mistakes')).list.length, 0);
  await boss.patch(`/api/mistakes/${one.id}`, { note: '=1+1', status: 'done' });
  const csv = (await boss.get('/api/mistakes.csv')).toString();
  assert.match(csv, /"'=1\+1"/);
  const img = V.images.find((i) => i.type === 'commitment_letter');
  V = await an.patch(`/api/images/${img.id}`, { doc_type: 'other' });
  assert.equal(dossier(CON).items.some((i) => i.stem === 'duoi18_dc2'), false);
  assert.ok(pending().some((x) => x.kind === 'doc' && x.wrong === 'Giấy cam kết'));
  V = await an.patch(`/api/images/${img.id}`, { doc_type: 'commitment_letter' });
  assert.ok(file(CON, 'duoi18_dc2'));
  assert.equal(pending().some((x) => x.kind === 'doc'), false);
});

test('nhà: mỗi nhà 1 bucket, chưa chọn nhà thì không đẩy, đã đẩy thì không đổi nhà', async () => {
  assert.deepEqual(V.houses.map((x) => x.name), ['Hai', 'Phong']);
  assert.equal(V.house, 'phong');
  assert.equal(V.houseLocked, true, 'hồ sơ con đã đẩy ở bước trước');
  await an.patch(`/api/batches/${B}`, { house: 'hai' }, 409);
  assert.equal((await an.get(`/api/dossiers/${dossier(ME).id}/push-plan`)).bucket, 'bk');
  // đợt mới lấy nhà của đợt gần nhất; admin chưa có đợt nào thì phải chọn
  const mine = (await an.post('/api/batches', { name: 'x' })).id;
  assert.equal((await an.get(`/api/batches/${mine}`)).house, 'phong');
  const other = (await boss.post('/api/batches', { name: 'y' })).id;
  assert.equal((await boss.get(`/api/batches/${other}`)).house, '');
  await boss.patch(`/api/batches/${other}`, { house: 'hai' });
  for (const id of [mine, other]) await boss.del(`/api/batches/${id}`);
});

test('R2: đẩy, đổi tên thì xoá tên cũ, file lạ không bị xoá, lỗi giữa chừng không mất file cũ', async () => {
  const d = dossier(ME);
  const dir = `ho-so/${d.folder}/`;
  bucket.set(`${dir}cua_nguoi_khac.jpg`, Buffer.from('x'));
  await binh.get(`/api/dossiers/${d.id}/push-plan`, 404);
  await binh.post(`/api/items/${d.items[0].id}/push`, {}, 404);
  let plan = await push(an, d.id);
  assert.equal(plan.add.length, 16);
  assert.deepEqual(plan.foreign, ['cua_nguoi_khac.jpg']);
  assert.ok(bucket.has(`${dir}qmoi_1.png`));
  assert.ok(dossier(ME).items.every((i) => i.cloud === 'synced'));

  V = await an.patch(`/api/items/${file(ME, 'qcm_4').id}`, { stem: 'qkhac_2' });
  assert.equal(file(ME, 'qkhac_2').cloud, 'changed');
  failPut = 'qkhac_2.png';
  await an.post(`/api/items/${file(ME, 'qkhac_2').id}/push`, {}, 502);
  await an.post(`/api/dossiers/${d.id}/push-finish`, {}, 409);
  assert.ok(bucket.has(`${dir}qcm_4.png`), 'đẩy lỗi thì tên cũ còn nguyên');
  failPut = '';
  plan = await push(an, d.id);
  assert.deepEqual([plan.add, plan.remove], [['qkhac_2.png'], ['qcm_4.png']]);
  assert.equal(bucket.has(`${dir}qcm_4.png`), false);
  assert.ok(bucket.has(`${dir}cua_nguoi_khac.jpg`));

  // đổi tên thư mục
  V = await an.patch(`/api/dossiers/${d.id}`, { folder: 'Hồ sơ mới' });
  await push(an, d.id);
  assert.equal([...bucket.keys()].filter((k) => k.startsWith(dir)).length, 1);
  assert.equal([...bucket.keys()].filter((k) => k.startsWith('ho-so/Ho_so_moi/')).length, 16);
  await an.patch(`/api/dossiers/${dossier(CON).id}`, { folder: 'ho_so_MOI' }, 409);
  // ai đó xoá trên R2 thì lần sau đẩy lại
  bucket.delete('ho-so/Ho_so_moi/qmoi_1.png');
  assert.deepEqual((await an.get(`/api/dossiers/${d.id}/push-plan`)).add, ['qmoi_1.png']);
});

test('quản lý trên R2: xem, xoá từng file, xoá cả hồ sơ', async () => {
  const d = dossier(ME);
  const dir = 'ho-so/Ho_so_moi/';
  await push(an, d.id);
  bucket.set(`${dir}la.jpg`, Buffer.from('la'));
  await binh.get(`/api/dossiers/${d.id}/r2`, 404);
  let r = await an.get(`/api/dossiers/${d.id}/r2`);
  assert.equal(r.path, dir);
  assert.equal(r.files.length, 17);
  assert.deepEqual(r.missing, []);
  assert.equal(r.files.find((f) => f.name === 'la.jpg').state, 'foreign');
  const q = r.files.find((f) => f.name === 'qmoi_1.png');
  assert.equal(q.state, 'synced');
  assert.ok(q.itemId && q.size > 0);
  assert.deepEqual(await an.get(`/api/dossiers/${d.id}/r2/file?name=qmoi_1.png`), bucket.get(`${dir}qmoi_1.png`));
  await an.get(`/api/dossiers/${d.id}/r2/file?name=..%2F..%2Fx`, 400);

  // xoá 1 file thuộc hồ sơ: mất trên R2 và bỏ khỏi hồ sơ
  const q2 = file(ME, 'qmoi_2');
  V = await an.del(`/api/dossiers/${d.id}/r2/file?name=qmoi_1.png`);
  assert.equal(bucket.has(`${dir}qmoi_1.png`), false);
  const qmoi = dossier(ME).items.filter((i) => i.slot === 'qmoi');
  assert.deepEqual(qmoi.map((i) => i.stem).sort(), qmoi.map((_, n) => `qmoi_${n + 1}`), 'tự đánh số lại, không để lỗ');
  assert.equal(file(ME, 'qmoi_1').id, q2.id);
  assert.equal(dossier(ME).items.length, 15);
  r = await an.get(`/api/dossiers/${d.id}/r2`);
  assert.equal(r.files.length, 16);
  assert.ok(dossier(ME).items.every((i) => i.cloud === (i.slot === 'qmoi' ? 'changed' : 'synced')), 'chỉ file bị đánh số lại là cần đẩy lại');
  // xoá file lạ
  V = await an.del(`/api/dossiers/${d.id}/r2/file?name=la.jpg`);
  assert.equal(bucket.has(`${dir}la.jpg`), false);

  // xoá cả hồ sơ: file lạ chỉ mất khi chọn all
  bucket.set(`${dir}la.jpg`, Buffer.from('la'));
  V = await an.del(`/api/dossiers/${d.id}/r2`);
  assert.deepEqual([...bucket.keys()].filter((k) => k.startsWith(dir)), [`${dir}la.jpg`]);
  assert.equal(dossier(ME).pushed, 0);
  assert.equal(dossier(ME).items.length, 15, 'hồ sơ trong công cụ còn nguyên');
  V = await an.del(`/api/dossiers/${d.id}/r2?all=1`);
  assert.equal([...bucket.keys()].filter((k) => k.startsWith(dir)).length, 0);
  // đẩy lại được
  await push(an, d.id);
  assert.equal([...bucket.keys()].filter((k) => k.startsWith(dir)).length, 15);
});

test('ZIP giải nén được', async () => {
  const z = path.join(tmp, 'a.zip');
  fs.writeFileSync(z, await an.get(`/api/dossiers/${dossier(CON).id}/zip`));
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'bsdtar';
  const out = execFileSync(tar, ['-tf', z]).toString().trim().split(/\r?\n/);
  assert.equal(out.length, dossier(CON).items.length);
  execFileSync(tar, ['-xf', z, '-C', tmp]);
  assert.equal((await sharp(path.join(tmp, dossier(CON).folder, 'qcm_1.png')).metadata()).width, 60);
});

test('khoá tài khoản là mất quyền ngay; xoá đợt thì lịch sử sai vẫn còn', async () => {
  const u = (await boss.get('/api/users')).find((x) => x.username === 'binh.nv');
  await boss.patch(`/api/users/${u.id}`, { active: false });
  await binh.get('/api/batches', 401);
  await binh.login('binh.nv', STAFF_PW, 403);
  const n = (await an.get('/api/mistakes')).list.length;
  await an.del(`/api/batches/${B}`, 403);
  const ours = [...bucket.keys()].filter((k) => k.startsWith('ho-so/Ho_so_moi/'));
  assert.ok(ours.length);
  bucket.set('ho-so/Ho_so_moi/la.jpg', Buffer.from('la'));
  await boss.del(`/api/batches/${B}?r2=1`);
  assert.deepEqual([...bucket.keys()].filter((k) => k.startsWith('ho-so/Ho_so_moi/')), ['ho-so/Ho_so_moi/la.jpg'], 'xoá đợt kèm R2: chỉ xoá file công cụ đẩy');
  assert.equal(fs.existsSync(path.join(tmp, 'files', String(B))), false);
  assert.equal((await an.get('/api/mistakes')).list.length, n);
  assert.equal((await an.get('/api/costs')).all.calls, KEYS.length, 'xoá đợt thì tiền đã tiêu vẫn còn');
});

test('tài khoản: sửa tên đăng nhập, xoá thì đợt chuyển sang người nhận', async () => {
  await boss.post('/api/users', { username: 'tam.nv', name: 'Tâm', password: STAFF_PW });
  const tam = client();
  await tam.login('tam.nv', STAFF_PW);
  const id = (await tam.post('/api/batches', { name: 'Đợt của Tâm' })).id;
  const u = () => boss.get('/api/users').then((l) => l.find((x) => x.name === 'Tâm'));
  await an.patch(`/api/users/${(await u()).id}`, { name: 'x' }, 403);
  await boss.patch(`/api/users/${(await u()).id}`, { username: 'an.nv' }, 409);
  await boss.patch(`/api/users/${(await u()).id}`, { username: 'tam2.nv' });
  assert.equal((await u()).username, 'tam2.nv');
  const me = await boss.get('/api/me');
  await boss.del(`/api/users/${me.id}`, 400);
  await an.del(`/api/users/${(await u()).id}`, 403);
  await boss.del(`/api/users/${(await u()).id}?to=${me.id}`);
  assert.equal(await u(), undefined);
  await tam.get('/api/batches', 401);
  assert.equal((await boss.get(`/api/batches/${id}`)).userName, 'Quản trị');
  await boss.del(`/api/batches/${id}`);
});
