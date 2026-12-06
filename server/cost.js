'use strict';
// Tiền GPT: ghi số token thật mà OpenAI trả về sau mỗi lần đọc ảnh, nhân với bảng giá.
const db = require('./db');
const cfg = require('./config');

// USD cho 1 triệu token: [đầu vào, đầu vào đọc từ cache, ghi cache, đầu ra]
// Giá Standard lấy từ https://developers.openai.com/api/docs/pricing ngày 2026-12-04.
const PRICES = {
  'gpt-6-luna': [0.10, 0.01, 0.125, 0.50],
  'gpt-6.1-terra': [1, 0.05, 1.25, 5],
  'gpt-6.1-sol': [2, 0.10, 2.50, 10],
  'gpt-6.2-sol': [2, 0.10, 2.50, 10],
  'gpt-5.6-luna': [0.20, 0.02, 0.25, 1.20],
  'gpt-5.6-terra': [2, 0.20, 2.50, 12],
  'gpt-5.4-mini': [0.75, 0.075, 0.75, 4.50],
  'gpt-5.4-nano': [0.20, 0.02, 0.20, 1.25],
  'gpt-5-mini': [0.25, 0.025, 0.25, 2],
  'gpt-4.1-mini': [0.40, 0.10, 0.40, 1.60],
  'gpt-4.1': [2, 0.50, 2, 8],
  'gpt-4o-mini': [0.15, 0.075, 0.15, 0.60],
  'gpt-4o': [2.50, 1.25, 2.50, 10],
};
// OPENAI_PRICE trong .env được ưu tiên, và chỉ áp cho model đang chọn
function priceOf(model) {
  if (cfg.openai.price && model === cfg.openai.model) return cfg.openai.price;
  return PRICES[model] || PRICES[model.replace(/-\d{4}-\d\d-\d\d$/, '')] || null;
}

const n = (v) => Math.max(0, Math.round(Number(v) || 0));
function usdOf(model, u) {
  const p = priceOf(model);
  return p && ((u.input - u.cached - u.written) * p[0] + u.cached * p[1] + u.written * p[2] + u.output * p[3]) / 1e6;
}

// usage = phần "usage" trong trả lời của OpenAI. Giá được chốt lúc gọi, sau này đổi giá không làm đổi số cũ
function record(batch, imageId, model, usage) {
  if (!usage) return;
  const d = usage.input_tokens_details || {};
  const input = n(usage.input_tokens);
  const cached = Math.min(input, n(d.cached_tokens));
  const u = { input, cached, written: Math.min(input - cached, n(d.cache_write_tokens)), output: n(usage.output_tokens) };
  db.run('INSERT INTO ai_usage (batch_id, user_id, image_id, model, input, cached, written, output, usd, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    batch.id, batch.user_id, imageId, model, u.input, u.cached, u.written, u.output, usdOf(model, u), Date.now());
}

// where là câu cố định trong code, không ghép dữ liệu người dùng
function sum(where, ...args) {
  const rows = db.all(`SELECT model, input, cached, written, output, usd FROM ai_usage WHERE ${where}`, ...args);
  const t = { calls: rows.length, input: 0, output: 0, usd: 0, unpriced: 0 };
  for (const r of rows) {
    const usd = r.usd ?? usdOf(r.model, r); // lúc đọc chưa có giá thì tính theo giá bây giờ
    t.input += r.input; t.output += r.output;
    if (usd === null) t.unpriced++; else t.usd += usd;
  }
  return { ...t, vnd: t.usd * cfg.usdVnd };
}
function ofBatch(id) {
  // ảnh đã đọc từ trước khi có phần tính phí
  const before = db.get("SELECT COUNT(*) c FROM images i WHERE i.batch_id = ? AND i.status = 'done' AND i.analysis IS NOT NULL AND i.source IS NULL AND NOT EXISTS (SELECT 1 FROM ai_usage u WHERE u.image_id = i.id)", id).c;
  return { ...sum('batch_id = ?', id), before };
}

function routes(app) {
  // Tính cả đợt đã xoá, vì tiền đã tiêu rồi
  app.get('/api/costs', (req, res) => {
    const [w, a] = req.user.role === 'admin' ? ['1 = 1', []] : ['user_id = ?', [req.user.id]];
    const d = new Date();
    const start = (back) => new Date(d.getFullYear(), d.getMonth() - back, 1).getTime();
    res.json({
      month: sum(`${w} AND created >= ?`, ...a, start(0)), last: sum(`${w} AND created >= ? AND created < ?`, ...a, start(1), start(0)), all: sum(w, ...a),
      model: cfg.openai.model, price: priceOf(cfg.openai.model), rate: cfg.usdVnd,
    });
  });
}

module.exports = { record, ofBatch, routes };
