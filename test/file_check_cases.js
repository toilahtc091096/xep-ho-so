// Chạy: node test/file_check_cases.js
'use strict';
const assert = require('assert');
const FC = require('../src/file_check.js');

let passed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e.message}`); }
}
const F = (...names) => names.map((n) => (typeof n === 'string' ? { rel: n, size: 100000 } : n));
const BASIC_N = ['IMG_2041.jpg', 'IMG_2042.jpg', 'scan_01.jpg'];   // hộ chiếu, ảnh thẻ, 1 trang trắng
const run = (files, visa, house = 'HAI', relation = 'ME') => FC.checkFolder(F(...files), { visa, house, relation });
const msgs = (r) => [...r.folder, ...r.files.flatMap((f) => f.issues)];
const hasMsg = (r, level, re) => msgs(r).some((i) => i.level === level && re.test(i.msg));
const fileOf = (r, rel) => r.files.find((f) => f.rel === rel);

// ---------- thư mục đúng: không chặn nhầm ----------
const GOOD = [
  ['L', 'HAI', ['IMG_2041.jpg', 'IMG_2042.jpg', 'scan_01.jpg', 'scan_02.jpg', 'ct07.pdf', 'visa2023.jpg', 'tt_cha.jpg', 'tt_me.jpg', 'con_1.jpg', 'con_2.jpg', 'vo_chong.jpg']],
  ['L', 'TAI', ['IMG_2041.jpg', 'IMG_2042.jpg', 'cv_1.jpg', 'cv_2.jpg', 'duoi18_ks.jpg', 'duoi18_dc1.jpg', 'duoi18_dc2.jpg', 'duoi18_pay.jpg']],
  ['M', 'HAI', [...BASIC_N, 'thumoi.jpg', 'dktq_1.jpg', 'dktq_2.jpg', 'dkvn.pdf', 'qdct.jpg', 'cv_1.jpg']],
  ['F', 'PHONG', [...BASIC_N, 'fthumoi_1.jpg', 'fqddh_1.pdf']],
  ['X1', 'TAI', ['IMG_2041.jpg', 'IMG_2042.jpg', 'xnh_1.jpg', 'xjw_1.pdf']],
  ['X2', 'HAI', [...BASIC_N, 'xjw_1.jpg']],
  ['Q1', 'HAI', [...BASIC_N, 'qmoi_1.jpg', 'qmoi_2.jpg', 'qcm_1.jpg', 'qcm_2.jpg', 'qcm_3.jpg', 'qcm_4.jpg', 'qchuki_1_goc.png', 'qbaolanh_1.png', 'qkhac_1.jpg', 'qthumoi_1.jpg']],
  ['Q2', 'TAI', ['IMG_2041.jpg', 'IMG_2042.jpg', 'qmoi_1.jpg', 'qmoi_2.jpg', 'qmoi_3.jpg', 'qmoi_4.jpg', 'qcm_1.jpg', 'qcm_2.jpg', 'qcm_3.jpg', 'qcm_4.jpg', 'qcm_5.jpg', 'qchuki_1.png']],
  ['S2', 'PHONG', [...BASIC_N, 'smoi_1.jpg', 'smoi_2.jpg', 'smoi_ruot_1.jpg', 'scm_1.jpg', 'scm_2.jpg', 'schuki_1.png', 'skhac_1.jpg', 'sthumoi_1.pdf']],
  ['Q2', 'TAI', [...BASIC_N, 'qmoi_1.jpg', 'qcm_1.jpg', 'duoi18_ks.jpg', 'duoi18_dc1.jpg', 'duoi18_dc2.jpg']],
  ['Q2', 'HAI', [...BASIC_N, 'qmoi_1.jpg', 'qcm_1.jpg', 'duoi18_pay.jpg', 'duoi18_tt1.jpg', 'duoi18_tt2.jpg']],
  ['L', 'PHONG', [...BASIC_N, 'duoi18_pay.jpg']],
];
GOOD.forEach(([visa, house, files], i) => test(`good #${i + 1} ${visa} ${house}`, () => {
  const r = run(files, visa, house);
  assert.strictEqual(r.errors, 0, JSON.stringify(msgs(r).filter((x) => x.level === 'err')));
  assert.strictEqual(r.warns, 0, JSON.stringify(msgs(r).filter((x) => x.level === 'warn')));
}));

// ---------- 1. ký tự ----------
test('1 dấu / dấu cách -> warn + tên gợi ý', () => {
  const r = run([...BASIC_N, 'Ảnh hộ chiếu (1).jpg'], 'L');
  const f = fileOf(r, 'Ảnh hộ chiếu (1).jpg');
  assert.strictEqual(f.level, 'warn');
  assert.strictEqual(f.issues[0].fix, 'Anh_ho_chieu_1');
});
test('1 slug đ', () => assert.strictEqual(FC.slug('đăng ký'), 'dang_ky'));

// ---------- 2. đuôi, dung lượng ----------
test('2 heic -> err', () => assert.strictEqual(fileOf(run([...BASIC_N, 'IMG_1.HEIC'], 'L'), 'IMG_1.HEIC').level, 'err'));
test('2 docx -> err', () => assert.strictEqual(fileOf(run([...BASIC_N, 'thu.docx'], 'L'), 'thu.docx').level, 'err'));
test('2 file quá lớn -> err', () => {
  const r = FC.checkFolder([...F(...BASIC_N), { rel: 'big.jpg', size: 60 * 1024 * 1024 }], { visa: 'L', house: 'HAI' });
  assert.strictEqual(fileOf(r, 'big.jpg').level, 'err');
});
test('2 file 20MB -> warn', () => {
  const r = FC.checkFolder([...F(...BASIC_N), { rel: 'big.jpg', size: 20 * 1024 * 1024 }], { visa: 'L', house: 'HAI' });
  assert.strictEqual(fileOf(r, 'big.jpg').level, 'warn');
});

// ---------- 3. tiền tố của loại khác ----------
test('3 qmoi_ trong S2 -> err, gợi ý smoi_', () => {
  const r = run([...BASIC_N, 'qmoi_1.jpg', 'smoi_2.jpg', 'scm_1.jpg'], 'S2');
  const f = fileOf(r, 'qmoi_1.jpg');
  assert.strictEqual(f.level, 'err');
  assert.strictEqual(f.issues[0].fix, 'smoi_1');
});
test('3 scm_ trong Q2 -> err, gợi ý qcm_', () => assert.strictEqual(fileOf(run([...BASIC_N, 'qmoi_1.jpg', 'scm_1.jpg'], 'Q2'), 'scm_1.jpg').issues[0].fix, 'qcm_1'));
test('3 thumoi trong F -> err, gợi ý fthumoi_1', () => {
  const f = fileOf(run([...BASIC_N, 'thumoi.jpg', 'fqddh_1.jpg'], 'F'), 'thumoi.jpg');
  assert.strictEqual(f.level, 'err');
  assert.strictEqual(f.issues[0].fix, 'fthumoi_1');
});
test('3 thumoi trong Q1 -> gợi ý qthumoi_1', () => assert.strictEqual(fileOf(run([...BASIC_N, 'qmoi_1.jpg', 'qcm_1.jpg', 'thumoi.jpg'], 'Q1'), 'thumoi.jpg').issues[0].fix, 'qthumoi_1'));
test('3 qthumoi trong S2 -> gợi ý sthumoi_1', () => assert.strictEqual(fileOf(run([...BASIC_N, 'smoi_1.jpg', 'smoi_2.jpg', 'scm_1.jpg', 'qthumoi_1.jpg'], 'S2'), 'qthumoi_1.jpg').issues[0].fix, 'sthumoi_1'));
test('3 fthumoi trong M -> err', () => assert.strictEqual(fileOf(run([...BASIC_N, 'fthumoi_1.jpg'], 'M'), 'fthumoi_1.jpg').level, 'err'));
test('3 xnh trong F -> err', () => assert.strictEqual(fileOf(run([...BASIC_N, 'fthumoi_1.jpg', 'fqddh_1.jpg', 'xnh_1.jpg'], 'F'), 'xnh_1.jpg').level, 'err'));
test('3 dkvn trong L -> err', () => assert.strictEqual(fileOf(run([...BASIC_N, 'dkvn.jpg'], 'L'), 'dkvn.jpg').level, 'err'));

// ---------- 4. sai dạng tên ----------
test('4 cv1 -> err, gợi ý cv_1', () => {
  const f = fileOf(run([...BASIC_N, 'cv1.jpg'], 'L'), 'cv1.jpg');
  assert.strictEqual(f.level, 'err');
  assert.strictEqual(f.issues[0].fix, 'cv_1');
});
test('4 smoi_1_ruot -> err, gợi ý smoi_ruot_1', () => {
  const f = fileOf(run([...BASIC_N, 'smoi_1.jpg', 'smoi_2.jpg', 'scm_1.jpg', 'smoi_1_ruot.jpg'], 'S2'), 'smoi_1_ruot.jpg');
  assert.strictEqual(f.level, 'err');
  assert.strictEqual(f.issues[0].fix, 'smoi_ruot_1');
});
test('4 smoiruot -> warn (n8n vẫn nhận), gợi ý smoi_ruot_1', () => {
  const f = fileOf(run([...BASIC_N, 'smoi_1.jpg', 'smoi_2.jpg', 'scm_1.jpg', 'smoiruot.jpg'], 'S2'), 'smoiruot.jpg');
  assert.strictEqual(f.level, 'warn');
  assert.strictEqual(f.issues[0].fix, 'smoi_ruot_1');
});
test('4 qchuki_goc_1 -> warn, gợi ý qchuki_1_goc', () => {
  const f = fileOf(run([...BASIC_N, 'qmoi_1.jpg', 'qcm_1.jpg', 'qchuki_goc_1.png'], 'Q2'), 'qchuki_goc_1.png');
  assert.strictEqual(f.level, 'warn');
  assert.strictEqual(f.issues[0].fix, 'qchuki_1_goc');
});
test('4 duoi18ks -> err, gợi ý duoi18_ks', () => {
  const f = fileOf(run([...BASIC_N, 'duoi18ks.jpg'], 'L', 'TAI'), 'duoi18ks.jpg');
  assert.strictEqual(f.level, 'err');
  assert.strictEqual(f.issues[0].fix, 'duoi18_ks');
});
test('4 duoi_18_dc1 -> err', () => assert.strictEqual(fileOf(run([...BASIC_N, 'duoi_18_dc1.jpg'], 'L', 'TAI'), 'duoi_18_dc1.jpg').issues[0].fix, 'duoi18_dc1'));
test('4 Bắc duoi_18_dc1 -> gợi ý duoi18_tt1', () => assert.strictEqual(fileOf(run([...BASIC_N, 'duoi_18_dc1.jpg'], 'L', 'HAI'), 'duoi_18_dc1.jpg').issues[0].fix, 'duoi18_tt1'));
test('4 Bắc duoi_18_pay -> gợi ý duoi18_pay', () => assert.strictEqual(fileOf(run([...BASIC_N, 'duoi_18_pay.jpg'], 'L', 'HAI'), 'duoi_18_pay.jpg').issues[0].fix, 'duoi18_pay'));
test('4 con1 -> err (n8n không nhận)', () => assert.strictEqual(fileOf(run([...BASIC_N, 'con1.jpg'], 'L'), 'con1.jpg').level, 'err'));
test('4 qmoi1 -> warn (n8n vẫn nhận)', () => assert.strictEqual(fileOf(run([...BASIC_N, 'qmoi1.jpg', 'qcm_1.jpg'], 'Q2'), 'qmoi1.jpg').level, 'warn'));

// ---------- 5. trùng, nhảy số ----------
test('5 trùng tên khác đuôi -> warn', () => assert.strictEqual(fileOf(run([...BASIC_N, 'tt_cha.jpg', 'tt_cha.png'], 'L'), 'tt_cha.png').level, 'warn'));
test('5 nhảy số qcm_1, qcm_3 -> warn', () => assert.ok(hasMsg(run([...BASIC_N, 'qmoi_1.jpg', 'qcm_1.jpg', 'qcm_3.jpg'], 'Q2'), 'warn', /thiếu qcm_2/)));
test('5 chỉ có qcm_2 -> warn thiếu qcm_1', () => assert.ok(hasMsg(run([...BASIC_N, 'qmoi_1.jpg', 'qcm_2.jpg'], 'Q2'), 'warn', /thiếu qcm_1/)));

// ---------- 6. file cơ bản tối thiểu ----------
test('6 Bắc 2 file cơ bản -> warn (cần 1 trang trắng)', () => assert.ok(hasMsg(run(['a.jpg', 'b.jpg'], 'L', 'HAI'), 'warn', /trang trắng/)));
test('6 Bắc 3 file cơ bản -> ok', () => assert.strictEqual(run(['a.jpg', 'b.jpg', 'c.jpg'], 'L', 'PHONG').warns, 0));
test('6 Nam 2 file cơ bản -> ok', () => assert.strictEqual(run(['a.jpg', 'b.jpg'], 'L', 'TAI').warns, 0));
test('6 Nam 1 file cơ bản -> warn', () => assert.ok(hasMsg(run(['a.jpg'], 'L', 'TAI'), 'warn', /file cơ bản/)));

// ---------- 7, 8. Q / S2 ----------
test('7 Q1 thiếu qmoi -> err', () => assert.ok(hasMsg(run([...BASIC_N, 'qcm_1.jpg'], 'Q1'), 'err', /qmoi_1/)));
test('7 Q2 thiếu qcm -> err', () => assert.ok(hasMsg(run([...BASIC_N, 'qmoi_1.jpg'], 'Q2'), 'err', /qcm_1/)));
test('7 S2 thiếu smoi_2 -> err', () => assert.ok(hasMsg(run([...BASIC_N, 'smoi_1.jpg', 'scm_1.jpg'], 'S2'), 'err', /smoi_2/)));
test('7 S2 thiếu scm -> err', () => assert.ok(hasMsg(run([...BASIC_N, 'smoi_1.jpg', 'smoi_2.jpg'], 'S2'), 'err', /scm_1/)));
test('8 Q2 chưa chọn quan hệ -> err', () => assert.ok(hasMsg(run([...BASIC_N, 'qmoi_1.jpg', 'qcm_1.jpg'], 'Q2', 'HAI', ''), 'err', /Quan hệ/)));
test('8 S2 chưa chọn quan hệ -> err', () => assert.ok(hasMsg(run([...BASIC_N, 'smoi_1.jpg', 'smoi_2.jpg', 'scm_1.jpg'], 'S2', 'TAI', ''), 'err', /Quan hệ/)));
test('8 L không cần quan hệ', () => assert.strictEqual(run(BASIC_N, 'L', 'HAI', '').errors, 0));

// ---------- 9, 10. M / F / X ----------
test('9 M thiếu qdct -> warn Áp dụng M', () => {
  const r = run([...BASIC_N, 'thumoi.jpg', 'dktq.jpg', 'dkvn.jpg'], 'M');
  assert.strictEqual(r.errors, 0);
  assert.ok(hasMsg(r, 'warn', /qdct.*Áp dụng M/));
});
test('9 M không có giấy công ty -> warn Áp dụng M', () => {
  const r = run(BASIC_N, 'M');
  assert.strictEqual(r.errors, 0);
  assert.ok(hasMsg(r, 'warn', /thumoi, dktq, dkvn, qdct.*Áp dụng M/));
});
test('10 F thiếu fqddh -> warn Áp dụng F', () => assert.ok(hasMsg(run([...BASIC_N, 'fthumoi_1.jpg'], 'F'), 'warn', /fqddh.*Áp dụng F/)));
test('10 F không có giấy trường -> warn Áp dụng F', () => assert.ok(hasMsg(run(BASIC_N, 'F'), 'warn', /Áp dụng F/)));
test('10 X2 thiếu cả xnh, xjw -> err', () => assert.ok(hasMsg(run(BASIC_N, 'X2'), 'err', /xnh_1/)));

// ---------- 11, 12. giới hạn miền Bắc ----------
test('11 Bắc qmoi_3 -> warn, gợi ý qkhac_3', () => {
  const f = fileOf(run([...BASIC_N, 'qmoi_1.jpg', 'qmoi_2.jpg', 'qmoi_3.jpg', 'qcm_1.jpg'], 'Q2', 'HAI'), 'qmoi_3.jpg');
  assert.strictEqual(f.level, 'warn');
  assert.strictEqual(f.issues[0].fix, 'qkhac_3');
});
test('11 Nam qmoi_3 -> ok', () => assert.strictEqual(fileOf(run(['a.jpg', 'b.jpg', 'qmoi_1.jpg', 'qmoi_2.jpg', 'qmoi_3.jpg', 'qcm_1.jpg'], 'Q2', 'TAI'), 'qmoi_3.jpg').level, 'ok'));
test('12 Bắc Q1 5 qcm -> warn, qcm_5 không tải', () => assert.ok(hasMsg(run([...BASIC_N, 'qmoi_1.jpg', 'qcm_1.jpg', 'qcm_2.jpg', 'qcm_3.jpg', 'qcm_4.jpg', 'qcm_5.jpg'], 'Q1', 'HAI'), 'warn', /KHÔNG tải: qcm_5\.jpg/)));
test('12 Bắc S2 4 scm -> warn', () => assert.ok(hasMsg(run([...BASIC_N, 'smoi_1.jpg', 'smoi_2.jpg', 'scm_1.jpg', 'scm_2.jpg', 'scm_3.jpg', 'scm_4.jpg'], 'S2', 'PHONG'), 'warn', /scm_4/)));
test('12 Nam 5 qcm -> ok', () => assert.ok(!hasMsg(run(['a.jpg', 'b.jpg', 'qmoi_1.jpg', 'qcm_1.jpg', 'qcm_2.jpg', 'qcm_3.jpg', 'qcm_4.jpg', 'qcm_5.jpg'], 'Q1', 'TAI'), 'warn', /KHÔNG tải/)));

// ---------- 13. dưới 18 ----------
test('13 Nam có duoi18_ks, thiếu dc1 dc2 -> err', () => assert.ok(hasMsg(run([...BASIC_N, 'duoi18_ks.jpg'], 'L', 'TAI'), 'err', /duoi18_dc1, duoi18_dc2/)));
test('13 Nam không cần duoi18_pay', () => assert.strictEqual(run([...BASIC_N, 'duoi18_ks.jpg', 'duoi18_dc1.jpg', 'duoi18_dc2.jpg'], 'L', 'TAI').errors, 0));
test('13 Nam tên duoi18 lạ -> warn', () => assert.strictEqual(fileOf(run([...BASIC_N, 'duoi18_ks.jpg', 'duoi18_dc1.jpg', 'duoi18_dc2.jpg', 'duoi18_bo.jpg'], 'L', 'TAI'), 'duoi18_bo.jpg').level, 'warn'));
test('13 Bắc thiếu duoi18_pay -> err', () => assert.ok(hasMsg(run([...BASIC_N, 'duoi18_tt1.jpg'], 'L', 'HAI'), 'err', /thiếu duoi18_pay/)));
test('13 Bắc không đòi ks dc1 dc2', () => assert.ok(!hasMsg(run([...BASIC_N, 'duoi18_pay.jpg', 'duoi18_tt1.jpg'], 'L', 'HAI'), 'err', /duoi18_dc1/)));
test('13 Bắc duoi18_ks, dc1, dc2 -> ok (không chặn)', () => {
  const r = run([...BASIC_N, 'duoi18_pay.jpg', 'duoi18_ks.jpg', 'duoi18_dc1.jpg', 'duoi18_dc2.jpg'], 'L', 'HAI');
  assert.strictEqual(r.errors + r.warns, 0, JSON.stringify(msgs(r)));
});
test('13 Bắc 2 tên lạ -> gợi ý tt số trống tiếp theo', () => {
  const r = run([...BASIC_N, 'duoi18_pay.jpg', 'duoi18_tt1.jpg', 'duoi18_bo.jpg', 'duoi18_me.jpg'], 'L', 'HAI');
  assert.strictEqual(fileOf(r, 'duoi18_bo.jpg').issues[0].fix, 'duoi18_tt2');
  assert.strictEqual(fileOf(r, 'duoi18_me.jpg').issues[0].fix, 'duoi18_tt3');
});
test('13 Bắc tên duoi18 lạ -> warn, gợi ý duoi18_tt1', () => {
  const f = fileOf(run([...BASIC_N, 'duoi18_pay.jpg', 'duoi18_bo.jpg'], 'L', 'HAI'), 'duoi18_bo.jpg');
  assert.strictEqual(f.level, 'warn');
  assert.strictEqual(f.issues[0].fix, 'duoi18_tt1');
});
test('13 Bắc duoi18_tt_1 -> warn, gợi ý duoi18_tt1', () => assert.strictEqual(fileOf(run([...BASIC_N, 'duoi18_pay.jpg', 'duoi18_tt_1.jpg'], 'L', 'HAI'), 'duoi18_tt_1.jpg').issues[0].fix, 'duoi18_tt1'));
test('13 Bắc 5 file duoi18_ -> không cảnh báo số lượng', () => assert.ok(!hasMsg(run([...BASIC_N, 'duoi18_pay.jpg', 'duoi18_tt1.jpg', 'duoi18_tt2.jpg', 'duoi18_tt3.jpg', 'duoi18_tt4.jpg'], 'L', 'HAI'), 'warn', /chỉ tải lên 5/)));
test('13 Bắc 6 file duoi18_ -> warn 1 file không tải', () => assert.ok(hasMsg(run([...BASIC_N, 'duoi18_pay.jpg', 'duoi18_ks.jpg', 'duoi18_tt1.jpg', 'duoi18_tt2.jpg', 'duoi18_tt3.jpg', 'duoi18_tt4.jpg'], 'L', 'HAI'), 'warn', /chỉ tải lên 5 file dưới 18 — đang có 6 .* 1 file KHÔNG/)));
test('13 Nam 6 file duoi18_ -> không cảnh báo số lượng', () => assert.ok(!hasMsg(run(['a.jpg', 'b.jpg', 'duoi18_pay.jpg', 'duoi18_ks.jpg', 'duoi18_dc1.jpg', 'duoi18_dc2.jpg', 'duoi18_x.jpg', 'duoi18_y.jpg'], 'L', 'TAI'), 'warn', /chỉ tải lên/)));
test('13 Bắc nhảy số tt1, tt3 -> warn', () => assert.ok(hasMsg(run([...BASIC_N, 'duoi18_pay.jpg', 'duoi18_tt1.jpg', 'duoi18_tt3.jpg'], 'L', 'HAI'), 'warn', /thiếu duoi18_tt2/)));

// ---------- 14. nhắc người đi cùng ----------
test('14 L không có cv_ -> info (không phải lỗi)', () => {
  const r = run(BASIC_N, 'L');
  assert.ok(r.folder.some((x) => x.level === 'info'));
  assert.strictEqual(r.errors + r.warns, 0);
});

// ---------- 16. tên tự do chứa từ khoá n8n ----------
test('16 anh_con.jpg -> warn bị hiểu là con', () => assert.ok(/con/.test(fileOf(run([...BASIC_N, 'anh_con.jpg'], 'L'), 'anh_con.jpg').issues[0].msg)));
test('16 thong_tin_cong_viec.jpg -> warn (cho biết hệ thống hiểu là gì)', () => assert.strictEqual(fileOf(run([...BASIC_N, 'thong_tin_cong_viec.jpg'], 'L'), 'thong_tin_cong_viec.jpg').level, 'warn'));
test('đường dẫn thư mục con: chỉ xét tên file', () => assert.strictEqual(fileOf(run([...BASIC_N, 'sub/tt_me.jpg'], 'L'), 'sub/tt_me.jpg').level, 'ok'));

// ---------- tóm tắt các file sẽ tải lên ----------
const sumOf = (files, visa = 'L', house = 'HAI') => run(files, visa, house).summary
  .map((g) => `${g.label} (${g.files.length})` + (g.files.some((f) => f.what) ? ': ' + g.files.map((f) => `${f.name}=${f.what}`).join(', ') : ''));
test('tóm tắt: thư mục dưới 18 miền Bắc (3 cơ bản, pay, tt1, tt2, mẹ)', () => assert.deepStrictEqual(sumOf([
  '1795879923848_1186946361155714914_g6261581318853338367_c4e.jpg', '1795879923849_1186946361155714914_g6261581318853338367_edc.jpg',
  '1795879923850_1186946361155714914_g6261581318853338367_53f0.jpg', 'DUOI18_PAY.jpg', 'DUOI18_TT1.jpg', 'DUOI18_TT2.jpg', 'TT_ME.jpg']), [
  'File cơ bản (3)',
  'Người thân (cắt từ hộ khẩu) (1): TT_ME.jpg=mẹ',
  'Giấy dưới 18 (3): DUOI18_PAY.jpg=người trả tiền chuyến đi, DUOI18_TT1.jpg=giấy tờ dưới 18, tờ 1, DUOI18_TT2.jpg=giấy tờ dưới 18, tờ 2',
]));
test('tóm tắt: Q2 (người mời, quan hệ, chữ ký gốc, bảo lãnh, khác)', () => assert.deepStrictEqual(sumOf(
  [...BASIC_N, 'qmoi_2.jpg', 'qmoi_1.jpg', 'qcm_1.jpg', 'qchuki_1_goc.png', 'qbaolanh_1.png', 'qkhac_1.jpg', 'qthumoi_1.pdf'], 'Q2'), [
  'File cơ bản (3)',
  'Giấy tờ người mời (2): qmoi_1.jpg=giấy tờ người mời, tờ 1, qmoi_2.jpg=giấy tờ người mời, tờ 2',
  'Giấy chứng minh quan hệ (1): qcm_1.jpg=giấy quan hệ 1',
  'Thư mời khách đưa (1): qthumoi_1.pdf=thư mời khách tự đưa',
  'Chữ ký (2): qbaolanh_1.png=chữ ký người bảo lãnh, qchuki_1_goc.png=chữ ký người mời (giữ nét gốc)',
  'Giấy khác (1): qkhac_1.jpg=giấy khác 1',
]));
test('tóm tắt: M + người đi cùng, sắp con_2 sau con_1, con_10 sau con_2', () => assert.deepStrictEqual(sumOf(
  [...BASIC_N, 'thumoi.jpg', 'dktq_1.jpg', 'dkvn.jpg', 'qdct.jpg', 'cv_1.jpg', 'con_10.jpg', 'con_2.jpg', 'con_1.jpg'], 'M'), [
  'File cơ bản (3)',
  'Người thân (cắt từ hộ khẩu) (3): con_1.jpg=con thứ 1, con_2.jpg=con thứ 2, con_10.jpg=con thứ 10',
  'Người đi cùng (1): cv_1.jpg=hộ chiếu người đi cùng 1',
  'Giấy công ty (M) (4): dktq_1.jpg=đăng ký KD công ty TQ, dkvn.jpg=đăng ký KD công ty VN, qdct.jpg=quyết định cử đi công tác, thumoi.jpg=thư mời công ty TQ',
]));

// ---------- lkhac_ (giấy khác của visa L) ----------
test('lkhac_1 trong L -> ok', () => assert.strictEqual(fileOf(run([...BASIC_N, 'lkhac_1.jpg'], 'L'), 'lkhac_1.jpg').level, 'ok'));
test('lkhac_1 trong M -> err', () => assert.strictEqual(fileOf(run([...BASIC_N, 'lkhac_1.jpg'], 'M'), 'lkhac_1.jpg').level, 'err'));

test('S2 có duoi18_ -> warn hỏi lại', () => assert.ok(/hỏi lại/.test(fileOf(run([...BASIC_N, 'smoi_1.jpg', 'smoi_2.jpg', 'scm_1.jpg', 'duoi18_pay.jpg'], 'S2'), 'duoi18_pay.jpg').issues[0].msg)));

// ---------- rules.json khớp với src/file_check.js ----------
const rules = require('../rules.json');
const REGION_HOUSE = { north: 'HAI', south: 'TAI' };
rules.files.forEach((r) => r.examples.forEach((name) => {
  test(`rules.json ${name}: đúng nhóm`, () => assert.strictEqual(FC.n8nGroup(name + '.jpg'), r.group));
  r.visas.forEach((visa) => r.regions.forEach((region) =>
    test(`rules.json ${name} ${visa} ${region}: tên hợp lệ`, () => {
      const bad = FC.checkFile({ rel: name + '.jpg', size: 1000 }, { visa, house: REGION_HOUSE[region], north: region === 'north' });
      assert.deepStrictEqual(bad, []);
    })));
  if (r.own) Object.keys(rules.visas).filter((v) => !r.visas.includes(v)).forEach((visa) =>
    test(`rules.json ${name}: bị báo lỗi ở ${visa}`, () => {
      const bad = FC.checkFile({ rel: name + '.jpg', size: 1000 }, { visa, house: 'TAI', north: false });
      assert.ok(bad.some((i) => i.level === 'err'));
    }));
}));
test('rules.json: mọi ví dụ khớp pattern của chính nó', () => rules.files.forEach((r) =>
  r.examples.forEach((n) => assert.ok(new RegExp(r.pattern).test(n), `${n} / ${r.pattern}`))));
test('rules.json: mỗi tên chỉ khớp 1 dòng trong cùng visa + miền', () => rules.files.forEach((r) => r.examples.forEach((n) =>
  r.visas.forEach((v) => r.regions.forEach((g) => assert.strictEqual(
    rules.files.filter((x) => x.visas.includes(v) && x.regions.includes(g) && new RegExp(x.pattern).test(n)).length, 1, `${n} ${v} ${g}`))))));

console.log(`${passed} passed, ${failures.length} failed`);
if (failures.length) {
  failures.forEach((f) => console.log('FAIL ' + f));
  process.exit(1);
}
