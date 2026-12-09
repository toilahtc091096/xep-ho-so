'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const cfg = require('./config');

fs.mkdirSync(path.join(cfg.dataDir, 'files'), { recursive: true });
const db = new DatabaseSync(path.join(cfg.dataDir, 'app.db'));
// AUTOINCREMENT: không dùng lại id đã xoá, vì lịch sử sai và danh sách người có nhắc tới id
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL, pass TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','staff')), active INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
-- 1 đợt = 1 lần khách gửi ảnh, có thể ra nhiều hồ sơ
CREATE TABLE IF NOT EXISTS batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL,
  setup TEXT NOT NULL DEFAULT '{}', people TEXT NOT NULL DEFAULT '[]', created INTEGER NOT NULL, updated INTEGER NOT NULL);
-- analysis = AI đọc được; override = người dùng sửa loại giấy / chủ giấy
CREATE TABLE IF NOT EXISTS images (
  id INTEGER PRIMARY KEY AUTOINCREMENT, batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  orig_name TEXT NOT NULL, ext TEXT NOT NULL, size INTEGER NOT NULL, sha TEXT NOT NULL, ts INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'new', error TEXT NOT NULL DEFAULT '', analysis TEXT, override TEXT NOT NULL DEFAULT '{}',
  UNIQUE (batch_id, sha));
CREATE TABLE IF NOT EXISTS dossiers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL, title TEXT NOT NULL, folder TEXT NOT NULL UNIQUE COLLATE NOCASE,
  ignored TEXT NOT NULL DEFAULT '[]', UNIQUE (batch_id, person_id));
-- 1 file sẽ nộp. 1 ảnh có thể có nhiều item. locked = người dùng đã sửa tay; removed = người dùng đã bỏ
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, dossier_id INTEGER NOT NULL REFERENCES dossiers(id) ON DELETE CASCADE,
  image_id INTEGER NOT NULL REFERENCES images(id) ON DELETE CASCADE,
  slot TEXT NOT NULL, stem TEXT NOT NULL, suggested TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL DEFAULT '',
  locked INTEGER NOT NULL DEFAULT 0, removed INTEGER NOT NULL DEFAULT 0);
-- những gì công cụ này đã đẩy lên R2
CREATE TABLE IF NOT EXISTS r2_objects (
  key TEXT PRIMARY KEY, dossier_id INTEGER NOT NULL REFERENCES dossiers(id) ON DELETE CASCADE, sha TEXT NOT NULL, pushed INTEGER NOT NULL);
-- lịch sử sai: giữ lại cả khi đợt đã xoá
CREATE TABLE IF NOT EXISTS mistakes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ref TEXT NOT NULL UNIQUE, user_id INTEGER NOT NULL REFERENCES users(id),
  batch_id INTEGER, dossier_id INTEGER, image_id INTEGER,
  kind TEXT NOT NULL, cause TEXT NOT NULL, wrong TEXT NOT NULL, fixed TEXT NOT NULL, analysis TEXT NOT NULL DEFAULT '',
  context TEXT NOT NULL DEFAULT '{}', note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open',
  created INTEGER NOT NULL, updated INTEGER NOT NULL);
-- tiền GPT: 1 dòng cho mỗi lần đọc ảnh, giữ lại cả khi đợt đã xoá
CREATE TABLE IF NOT EXISTS ai_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT, batch_id INTEGER NOT NULL, user_id INTEGER NOT NULL, image_id INTEGER NOT NULL, model TEXT NOT NULL,
  input INTEGER NOT NULL, cached INTEGER NOT NULL, written INTEGER NOT NULL, output INTEGER NOT NULL, usd REAL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ix_usage ON ai_usage(batch_id);
CREATE INDEX IF NOT EXISTS ix_usage_image ON ai_usage(image_id);
CREATE INDEX IF NOT EXISTS ix_items ON items(dossier_id);
CREATE INDEX IF NOT EXISTS ix_mistakes ON mistakes(user_id, status);
UPDATE images SET status = 'new' WHERE status = 'running';
`);

// ảnh cắt ra từ ảnh khác: source = id ảnh gốc
if (!db.prepare("SELECT 1 x FROM pragma_table_info('images') WHERE name = 'source'").get()) db.exec('ALTER TABLE images ADD COLUMN source INTEGER');
// sha của file Word / Excel gốc, để thả lại thì biết là trùng
if (!db.prepare("SELECT 1 x FROM pragma_table_info('images') WHERE name = 'orig_sha'").get()) db.exec('ALTER TABLE images ADD COLUMN orig_sha TEXT');

// số trang PDF, biết sau khi vẽ ảnh xem trước
if (!db.prepare("SELECT 1 x FROM pragma_table_info('images') WHERE name = 'pages'").get()) db.exec('ALTER TABLE images ADD COLUMN pages INTEGER NOT NULL DEFAULT 0');

// ghi đè ảnh bằng phần đã cắt: các bản trước, để lấy lại được. [{ sha, ext, size, analysis, orig_sha }]
if (!db.prepare("SELECT 1 x FROM pragma_table_info('images') WHERE name = 'history'").get()) db.exec("ALTER TABLE images ADD COLUMN history TEXT NOT NULL DEFAULT '[]'");

// tên thư mục gốc khách gửi mà ảnh nằm trong (vd "CHU SON-Q2-LE THI NHUNG"). '' = thả lẻ từng file
if (!db.prepare("SELECT 1 x FROM pragma_table_info('images') WHERE name = 'dir'").get()) db.exec("ALTER TABLE images ADD COLUMN dir TEXT NOT NULL DEFAULT ''");

// nhà = bucket R2 của đợt (R2_BUCKET_<NHÀ>). '' = chưa chọn
if (!db.prepare("SELECT 1 x FROM pragma_table_info('batches') WHERE name = 'house'").get()) db.exec("ALTER TABLE batches ADD COLUMN house TEXT NOT NULL DEFAULT ''");

const cache = new Map();
const prep = (sql) => cache.get(sql) || (cache.set(sql, db.prepare(sql)), cache.get(sql));
module.exports = {
  all: (sql, ...a) => prep(sql).all(...a),
  get: (sql, ...a) => prep(sql).get(...a),
  run: (sql, ...a) => prep(sql).run(...a),
  // fn phải đồng bộ
  tx(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
  },
  close: () => db.close(),
};
