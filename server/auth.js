'use strict';
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const db = require('./db');
const cfg = require('./config');

const scrypt = promisify(crypto.scrypt);
const DAYS = 7;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const fail = (status, message) => Object.assign(new Error(message), { status });

async function hash(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${(await scrypt(password, salt, 64)).toString('hex')}`;
}
async function verify(password, stored) {
  const [salt, h] = stored.split(':');
  return crypto.timingSafeEqual(await scrypt(password, salt, 64), Buffer.from(h, 'hex'));
}
function checkPassword(p) {
  if (typeof p !== 'string' || p.length < 8 || p.length > 200) throw fail(400, 'Mật khẩu cần ít nhất 8 ký tự');
  return p;
}
function checkUsername(u) {
  const v = String(u || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,40}$/.test(v)) throw fail(400, 'Tên đăng nhập gồm 3-40 ký tự: chữ không dấu, số, dấu . _ -');
  return v;
}

// ---------- Dùng chung cho trang Tài khoản và script scripts/user.js ----------
const ROLES = ['admin', 'staff'];
const userBy = (key) => db.get(`SELECT * FROM users WHERE ${typeof key === 'number' ? 'id' : 'username'} = ?`, typeof key === 'number' ? key : String(key).trim().toLowerCase());
const activeAdmins = (exceptId) => db.get("SELECT COUNT(*) n FROM users WHERE role = 'admin' AND active = 1 AND id <> ?", exceptId).n;
async function createUser({ username, name, password, role }) {
  const u = checkUsername(username);
  if (userBy(u)) throw fail(409, 'Tên đăng nhập đã có');
  if (role !== undefined && !ROLES.includes(role)) throw fail(400, 'Quyền là admin hoặc staff');
  db.run('INSERT INTO users (username, name, pass, role, created) VALUES (?, ?, ?, ?, ?)', u, String(name || u).trim().slice(0, 80), await hash(checkPassword(password)), role === 'admin' ? 'admin' : 'staff', Date.now());
  return userBy(u);
}
// b = { username?, name?, role?, active?, password? }
async function updateUser(u, b) {
  const username = b.username === undefined ? u.username : checkUsername(b.username);
  if (username !== u.username && userBy(username)) throw fail(409, 'Tên đăng nhập đã có');
  if (b.role !== undefined && !ROLES.includes(b.role)) throw fail(400, 'Quyền là admin hoặc staff');
  const role = b.role ?? u.role;
  const active = b.active === undefined ? u.active : Number(!!b.active);
  const pass = b.password ? await hash(checkPassword(b.password)) : u.pass;
  if ((role !== 'admin' || !active) && !activeAdmins(u.id)) throw fail(400, 'Phải còn ít nhất 1 quản trị đang hoạt động');
  const name = b.name === undefined ? u.name : String(b.name).trim().slice(0, 80) || username;
  db.run('UPDATE users SET username = ?, role = ?, active = ?, pass = ?, name = ? WHERE id = ?', username, role, active, pass, name, u.id);
  if (!active || b.password) db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
  return userBy(u.id);
}
// Xoá tài khoản: đợt, lịch sử sai, phí AI của người đó chuyển sang người nhận (to)
function deleteUser(u, to) {
  if (!to || to.id === u.id) throw fail(400, 'Chọn người nhận lại các đợt của tài khoản này');
  if (!to.active) throw fail(400, 'Người nhận đang bị khoá');
  if (u.role === 'admin' && u.active && !activeAdmins(u.id)) throw fail(400, 'Phải còn ít nhất 1 quản trị đang hoạt động');
  db.tx(() => {
    for (const t of ['batches', 'mistakes', 'ai_usage']) db.run(`UPDATE ${t} SET user_id = ? WHERE user_id = ?`, to.id, u.id);
    db.run('DELETE FROM users WHERE id = ?', u.id); // phiên đăng nhập tự xoá theo
  });
}

// Tạo admin khi chưa có tài khoản nào
async function bootstrap() {
  if (db.get('SELECT 1 x FROM users LIMIT 1')) return;
  const pass = cfg.adminPassword || crypto.randomBytes(9).toString('base64url');
  db.run('INSERT INTO users (username, name, pass, role, created) VALUES (?, ?, ?, ?, ?)', checkUsername(cfg.adminUser), 'Quản trị', await hash(checkPassword(pass)), 'admin', Date.now());
  console.log(cfg.adminPassword ? `Đã tạo admin "${cfg.adminUser}".` : `\nTài khoản admin đầu tiên\n  Tên đăng nhập: ${cfg.adminUser}\n  Mật khẩu:      ${pass}\nMật khẩu này chỉ hiện một lần. Đăng nhập rồi đổi ngay.\n`);
}

const cookieOf = (req) => (/(?:^|;\s*)sid=([\w-]+)/.exec(req.headers.cookie || '') || [])[1] || '';
function setCookie(res, value, maxAge) {
  res.setHeader('Set-Cookie', `sid=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${cfg.cookieSecure ? '; Secure' : ''}`);
}

// Chặn dò mật khẩu: 8 lần sai trong 10 phút cho mỗi cặp tài khoản + IP
const tries = new Map();
const DUMMY = `${'0'.repeat(32)}:${'0'.repeat(128)}`;
async function login(req, res) {
  const username = String(req.body?.username || '').trim().toLowerCase().slice(0, 60);
  const password = String(req.body?.password || '').slice(0, 200);
  const now = Date.now();
  for (const [k, t] of tries) if (t.until < now) tries.delete(k);
  const key = `${username}|${req.socket.remoteAddress}`;
  const t = tries.get(key) || { n: 0, until: now + 600000 };
  if (t.n >= 8) throw fail(429, 'Sai quá nhiều lần. Thử lại sau 10 phút');
  t.n++;
  tries.set(key, t);
  const u = db.get('SELECT * FROM users WHERE username = ?', username);
  const ok = await verify(password, u ? u.pass : DUMMY);
  if (!u || !ok) throw fail(401, 'Sai tên đăng nhập hoặc mật khẩu');
  if (!u.active) throw fail(403, 'Tài khoản đã bị khoá. Hỏi quản trị');
  tries.delete(key);
  const token = crypto.randomBytes(32).toString('base64url');
  db.run('DELETE FROM sessions WHERE expires < ?', now);
  db.run('INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)', sha(token), u.id, now + DAYS * 864e5);
  setCookie(res, token, DAYS * 86400);
  res.json(pub(u));
}
function logout(req, res) {
  db.run('DELETE FROM sessions WHERE token = ?', sha(cookieOf(req)));
  setCookie(res, '', 0);
  res.json({ ok: true });
}
const pub = (u) => ({ id: u.id, username: u.username, name: u.name, role: u.role, active: !!u.active });

function required(req, res, next) {
  const u = db.get('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires > ? AND u.active = 1', sha(cookieOf(req)), Date.now());
  if (!u) throw fail(401, 'Cần đăng nhập');
  req.user = u;
  next();
}
function admin(req, res, next) {
  if (req.user.role !== 'admin') throw fail(403, 'Chỉ quản trị mới dùng được');
  next();
}

function routes(app) {
  app.get('/api/me', (req, res) => res.json(pub(req.user)));
  app.post('/api/me/password', async (req, res) => {
    if (!(await verify(String(req.body?.old || '').slice(0, 200), req.user.pass))) throw fail(400, 'Mật khẩu hiện tại không đúng');
    db.run('UPDATE users SET pass = ? WHERE id = ?', await hash(checkPassword(req.body.password)), req.user.id);
    db.run('DELETE FROM sessions WHERE user_id = ? AND token <> ?', req.user.id, sha(cookieOf(req)));
    res.json({ ok: true });
  });
  app.get('/api/users', admin, (req, res) => res.json(db.all('SELECT u.*, (SELECT COUNT(*) FROM batches b WHERE b.user_id = u.id) n FROM users u ORDER BY u.username').map((u) => ({ ...pub(u), batches: u.n }))));
  app.post('/api/users', admin, async (req, res) => {
    const b = req.body || {};
    await createUser({ ...b, role: b.role === 'admin' ? 'admin' : 'staff' });
    res.json({ ok: true });
  });
  const target = (req) => { const u = userBy(Number(req.params.id) || 0); if (!u) throw fail(404, 'Không có tài khoản này'); return u; };
  app.patch('/api/users/:id', admin, async (req, res) => {
    const b = req.body || {};
    await updateUser(target(req), { username: b.username, name: b.name, role: b.role === undefined ? undefined : b.role === 'admin' ? 'admin' : 'staff', active: b.active, password: b.password });
    res.json({ ok: true });
  });
  app.delete('/api/users/:id', admin, (req, res) => {
    const u = target(req);
    if (u.id === req.user.id) throw fail(400, 'Không tự xoá tài khoản đang dùng');
    deleteUser(u, userBy(Number(req.query.to) || req.user.id));
    res.json({ ok: true });
  });
}

module.exports = { bootstrap, login, logout, required, routes, fail, userBy, createUser, updateUser, deleteUser };
