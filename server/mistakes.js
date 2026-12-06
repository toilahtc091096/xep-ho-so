'use strict';
// Lịch sử sai: so bản cuối với gợi ý ban đầu, ghi lại gợi ý sai, bản sửa và phân tích nguyên nhân.
// Trong lúc sửa chỉ giữ nháp (status = 'draft', không hiện ra). Khi đẩy hồ sơ lên R2 xong mới chốt thành dòng lịch sử.
const db = require('./db');
const { fail } = require('./auth');
const N = require('./naming');

const CAUSES = {
  ai_read: 'AI nhận sai loại giấy hoặc đọc sai', rule: 'AI đọc đúng, quy tắc xếp sai', order: 'Đúng ô, sai số thứ tự',
  unclear: 'Ảnh khó đọc', relation: 'Suy sai quan hệ', choice: 'Không phải lỗi, chỉ là lựa chọn của người làm', manual: 'Nguyên nhân khác',
};
const KINDS = { name: 'Sai tên', extra: 'Thừa file', missing: 'Thiếu file', doc: 'Sai loại giấy', owner: 'Sai chủ giấy', relation: 'Sai quan hệ', person: 'Sai thông tin người' };
const OPEN = "status IN ('open', 'draft') AND note = ''";

// Giữ 1 dòng cho mỗi chỗ sai (ref): sửa nhiều lần thì cập nhật, sửa về như gợi ý thì xoá. Sửa lại thì về nháp, chờ lần đẩy R2 sau
function record(m) {
  const now = Date.now();
  db.run(`INSERT INTO mistakes (ref, user_id, batch_id, dossier_id, image_id, kind, cause, wrong, fixed, analysis, context, created, updated, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft')
    ON CONFLICT (ref) DO UPDATE SET kind = excluded.kind, cause = excluded.cause, wrong = excluded.wrong, fixed = excluded.fixed,
      analysis = excluded.analysis, context = excluded.context, status = 'draft', updated = excluded.updated
    WHERE fixed <> excluded.fixed OR kind <> excluded.kind`,
  m.ref, m.batch.user_id, m.batch.id, m.dossierId || null, m.imageId || null, m.kind, m.cause, m.wrong, m.fixed, m.analysis, JSON.stringify(m.context || {}), now, now);
}
const forget = (ref) => db.run(`DELETE FROM mistakes WHERE ref = ? AND ${OPEN}`, ref);
// Đẩy R2 xong: chốt nháp của hồ sơ này và phần chung của đợt (loại giấy, chủ giấy, người, quan hệ). Nháp của file đã mất thì bỏ
function commit(batchId, dossierId) {
  db.run("DELETE FROM mistakes WHERE status = 'draft' AND batch_id = ? AND ref LIKE 'item:%' AND NOT EXISTS (SELECT 1 FROM items i WHERE i.id = CAST(substr(ref, 6) AS INTEGER))", batchId);
  db.run("UPDATE mistakes SET status = 'open', updated = ? WHERE status = 'draft' AND batch_id = ? AND (dossier_id IS NULL OR dossier_id = ?)", Date.now(), batchId, dossierId);
}
// Xoá đợt: nháp chưa chốt thì bỏ luôn
const dropDrafts = (batchId) => db.run("DELETE FROM mistakes WHERE status = 'draft' AND batch_id = ?", batchId);

function context(batch, setup, dossier, image) {
  const rel = dossier && setup.rel[dossier.person_id]?.[setup.inviter];
  return { batch: batch.name, folder: dossier?.folder || '', visa: setup.visa, region: setup.region, inviter: rel || '', file: image?.orig_name || '' };
}

const HINT = {
  ai_read: 'Cần bổ sung dấu hiệu nhận ra giấy này cho AI, hoặc xin ảnh rõ hơn.',
  rule: 'AI đọc đúng loại giấy. Cần xem lại quy tắc xếp ô cho loại visa, miền và quan hệ này.',
  order: 'Đúng loại giấy, chỉ sai thứ tự. Xem lại thứ tự ưu tiên trong ô.',
  unclear: 'AI đã báo không chắc. Nên xin khách ảnh rõ hơn.',
};
function fromItem(batch, setup, dossier, item, image) {
  const ref = `item:${item.id}`;
  if (!image.analysis) return; // không dùng AI thì không có gợi ý để mà sai
  if (item.suggested && !item.removed && item.stem === item.suggested) { forget(ref); return; }
  if (!item.suggested && item.removed) { forget(ref); return; }
  const kind = !item.suggested ? 'missing' : item.removed ? 'extra' : 'name';
  const from = item.suggested ? N.slotOfStem(item.suggested) : '';
  const to = item.removed ? '' : N.slotOfStem(item.stem);
  const cause = N.causeOf(image.analysis, from, to);
  const read = `AI đọc là "${N.label(image.analysis.doc_type)}"${{ high: ', chắc chắn', medium: ', khá chắc', low: ', không chắc' }[image.analysis.confidence] || ''}.`;
  record({
    ref, batch, dossierId: dossier.id, imageId: image.id, kind, cause, wrong: item.suggested || '(không gợi ý)', fixed: item.removed ? '(bỏ ra)' : item.stem,
    analysis: [read, item.reason && `Lý do gợi ý: ${item.reason}.`, HINT[cause]].filter(Boolean).join(' '), context: context(batch, setup, dossier, image),
  });
}

function routes(app) {
  const scope = (req) => (req.user.role === 'admin' ? ['1 = 1', []] : ['m.user_id = ?', [req.user.id]]);
  const list = (req) => {
    const [w, a] = scope(req);
    return db.all(`SELECT m.*, u.name user_name, i.id img, i.ext ext FROM mistakes m JOIN users u ON u.id = m.user_id LEFT JOIN images i ON i.id = m.image_id AND i.batch_id = m.batch_id WHERE m.status <> 'draft' AND ${w} ORDER BY m.updated DESC LIMIT 2000`, ...a)
      .map((m) => ({ ...m, context: JSON.parse(m.context) }));
  };
  app.get('/api/mistakes', (req, res) => res.json({ causes: CAUSES, kinds: KINDS, list: list(req) }));
  app.get('/api/mistakes.csv', (req, res) => {
    // thêm ' trước ký tự mà Excel hiểu là công thức
    const cell = (v) => `"${String(v ?? '').replace(/^([=+\-@\t\r])/, "'$1").replace(/"/g, '""')}"`;
    const rows = list(req).map((m) => [new Date(m.updated).toLocaleString('sv-SE'), m.user_name, m.context.batch, m.context.folder, m.context.visa, m.context.region === 'north' ? 'Bắc' : 'Nam', m.context.file, KINDS[m.kind], m.wrong, m.fixed, CAUSES[m.cause], m.analysis, m.note, m.status === 'done' ? 'Đã xử lý' : 'Chưa xử lý']);
    const head = ['Lúc', 'Người làm', 'Đợt', 'Hồ sơ', 'Visa', 'Miền', 'Ảnh gốc', 'Loại lỗi', 'Gợi ý', 'Sửa thành', 'Nguyên nhân', 'Phân tích', 'Ghi chú', 'Trạng thái'];
    res.attachment('lich-su-sai.csv').type('text/csv; charset=utf-8').send('﻿' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n'));
  });
  app.patch('/api/mistakes/:id', (req, res) => {
    const [w, a] = scope(req);
    const m = db.get(`SELECT m.* FROM mistakes m WHERE m.id = ? AND m.status <> 'draft' AND ${w}`, Number(req.params.id) || 0, ...a);
    if (!m) throw fail(404, 'Không có dòng này');
    const b = req.body || {};
    db.run('UPDATE mistakes SET note = ?, cause = ?, status = ? WHERE id = ?', b.note === undefined ? m.note : String(b.note).slice(0, 1000), CAUSES[b.cause] ? b.cause : m.cause, ['open', 'done'].includes(b.status) ? b.status : m.status, m.id);
    res.json({ ok: true });
  });
}

module.exports = { record, forget, commit, dropDrafts, fromItem, context, routes };
