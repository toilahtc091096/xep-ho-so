'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { images, doc, person, T0 } = require('./fixtures.js');
const { buildPeople, ownersOf, defaultSetup, normalize } = require('../server/people.js');
const N = require('../server/naming.js');

function run(imgs, change = {}) {
  const people = buildPeople(imgs);
  const owners = ownersOf(imgs, people);
  const setup = { ...defaultSetup(imgs, people, owners), ...change };
  const r = N.buildAll(imgs, people, owners, setup);
  const key = (id) => imgs.find((i) => i.id === id).key;
  const named = (name) => {
    const p = people.find((x) => x.name === name);
    const items = r.dossiers.find((d) => d.personId === p.id).items;
    return Object.fromEntries(items.map((i) => [i.slot === 'basic' ? `goc:${key(i.imageId)}` : i.stem, key(i.imageId)]));
  };
  return { people, owners, setup, r, named, key };
}

test('gộp người: 4 người, đọc đúng vai trò và loại visa', () => {
  const { people, setup } = run(images());
  assert.deepEqual(people.map((p) => p.han || p.name).sort(), ['TRAN THI LAN', 'WANG GIA AN', '刘某', '王明'].sort());
  const id = (n) => people.find((p) => p.name === n || p.han === n).id;
  assert.deepEqual([...setup.applicants].sort(), [id('TRAN THI LAN'), id('WANG GIA AN')].sort());
  assert.equal(setup.inviter, id('王明'));
  assert.equal(setup.payer, id('TRAN THI LAN'));
  assert.equal(setup.visa, 'Q2');
  assert.equal(setup.days, 60);
  assert.equal(setup.rel[id('WANG GIA AN')][id('王明')], 'bo');
  assert.equal(setup.rel[id('WANG GIA AN')][id('TRAN THI LAN')], 'me');
  assert.equal(setup.rel[id('TRAN THI LAN')][id('王明')], 'vo_chong');
});

test('Q2 miền Nam, hồ sơ vợ: đúng đáp án đã duyệt (15 file)', () => {
  assert.deepEqual(run(images()).named('TRAN THI LAN'), {
    'goc:hc_me': 'hc_me', 'goc:hc_me_cu': 'hc_me_cu', 'goc:anh_me': 'anh_me', 'goc:visa_me': 'visa_me',
    vo_chong: 'cc_truoc', con_1: 'hc_con', qmoi_1: 'cc_truoc', qmoi_2: 'cc_sau', qmoi_3: 'hc_wang',
    qcm_1: 'kh_bia', qcm_2: 'kh_trong', qcm_3: 'kh_ten', qcm_4: 'kh_dau', qthumoi_1: 'thu_me', qchuki_goc: 'chu_ky',
  });
});

test('Q2 miền Nam, hồ sơ con: đúng đáp án đã duyệt (19 file)', () => {
  assert.deepEqual(run(images()).named('WANG GIA AN'), {
    'goc:hc_con': 'hc_con', 'goc:anh_con': 'anh_con', 'goc:visa_con': 'visa_con',
    tt_cha: 'cc_truoc', tt_me: 'hc_me', qmoi_1: 'cc_truoc', qmoi_2: 'cc_sau', qmoi_3: 'hc_wang', qcm_1: 'khai_sinh',
    qthumoi_1: 'thu_con', qchuki_goc: 'chu_ky', qkhac_1: 'hc_me_cu', qkhac_2: 'hc_me', qkhac_3: 'to_khai', qkhac_4: 'kh_ten',
    duoi18_pay: 'hc_me', duoi18_ks: 'khai_sinh', duoi18_dc1: 'hc_me', duoi18_dc2: 'cam_ket',
  });
});

test('CCCD người lạ và mặt sau bản cũ bị loại, có ghi lý do', () => {
  const { r, key } = run(images());
  const un = Object.fromEntries(Object.entries(r.unused).map(([id, why]) => [key(Number(id)), why]));
  assert.deepEqual(Object.keys(un).sort(), ['cc_la', 'cc_sau_cu']);
  assert.match(un.cc_la, /không liên quan/);
  assert.match(un.cc_sau_cu, /Bản cũ/);
});

test('tên sinh ra qua được bộ kiểm tra tên, cả 2 miền', () => {
  for (const region of ['south', 'north']) {
    const { r, setup } = run(images(), { region });
    for (const d of r.dossiers) {
      const c = N.checkNames(d.items.map((i) => ({ rel: `${i.stem}.jpg`, size: 1000 })), setup);
      assert.equal(c.errors, 0, JSON.stringify(c.folder));
      assert.equal(c.files.filter((f) => f.level !== 'ok').length, 0, JSON.stringify(c.files.filter((f) => f.level !== 'ok')));
      for (const i of d.items) assert.equal(N.slotOfStem(i.stem), i.slot, i.stem);
    }
  }
});

test('miền Bắc: giấy dưới 18 dùng tt, tờ người mời thứ 3 sang qkhac', () => {
  const n = run(images(), { region: 'north' }).named('WANG GIA AN');
  assert.equal(n.duoi18_tt1, 'khai_sinh');
  assert.equal(n.duoi18_tt2, 'hc_me');
  assert.equal(n.duoi18_tt3, 'cam_ket');
  assert.equal(n.qmoi_3, undefined);
  assert.equal(n.qkhac_1, 'hc_wang');
});

test('đối chiếu nội dung: bắt số hộ chiếu sai trên thư mời và CCCD người lạ', () => {
  const imgs = images();
  const { people, owners, setup, r } = run(imgs);
  const an = people.find((p) => p.name === 'WANG GIA AN').id;
  const items = r.dossiers.find((d) => d.personId === an).items.map((i) => ({ image_id: i.imageId, slot: i.slot }));
  const now = new Date('2026-12-04');
  const w = N.contentWarnings(imgs, people, owners, setup, an, items, now);
  assert.deepEqual(w.map((x) => x.id.split(':')[0]), ['hc']);
  assert.match(w[0].msg, /E03000002.*P03000002/);
  items.push({ image_id: imgs.find((i) => i.key === 'cc_la').id, slot: 'qmoi' });
  assert.ok(N.contentWarnings(imgs, people, owners, setup, an, items, now).some((x) => x.id.startsWith('la:')));
});

test('thêm ảnh gửi bù: giữ id người cũ', () => {
  const a = images().filter((i) => !['cc_truoc', 'cc_sau'].includes(i.key));
  const first = buildPeople(a);
  const second = buildPeople(images(), first);
  for (const p of first) assert.ok(second.some((x) => x.id === p.id && (x.name || x.han) && x.dob === p.dob), p.id);
});

test('nextStem: số trống, _goc, duoi18, file cơ bản', () => {
  assert.equal(N.nextStem('qcm', ['qcm_1', 'qcm_2']), 'qcm_3');
  assert.equal(N.nextStem('qthumoi', ['qthumoi']), 'qthumoi_2');
  assert.equal(N.nextStem('qchuki', ['qchuki_goc']), 'qchuki_2_goc');
  assert.equal(N.nextStem('duoi18_dc', ['duoi18_dc1']), 'duoi18_dc2');
  assert.equal(N.nextStem('tt_me', []), 'tt_me');
  assert.equal(N.nextStem('tt_me', ['tt_me']), 'tt_me_2');
  assert.equal(N.nextStem('basic', [], 'Ảnh hộ chiếu (1).jpg'), 'Anh_ho_chieu_1');
  assert.equal(N.nextStem('basic', [], 'ảnh con.jpg'), 'giay_co_ban');
  assert.equal(N.nextStem('basic', [], 'qcm_1.jpg'), 'giay_co_ban');
});

const simple = (list) => list.map(([key, d], i) => ({ id: i + 1, key, orig_name: `anh${i}x.jpg`, ts: T0 + i, analysis: d, override: {} }));
const A = { name_latin: 'NGUYEN VAN A', dob: '1985-01-01', sex: 'M', nationality: 'VNM', passport_number: 'C1000001' };
const B = { name_latin: 'LE THI B', dob: '1987-01-01', sex: 'F', nationality: 'VNM', passport_number: 'C1000002' };

test('M: 4 giấy công ty, chủ doanh nghiệp, người sau trong đoàn', () => {
  const imgs = simple([['a', doc('passport_bio', [person('holder', A)])], ['b', doc('passport_bio', [person('holder', B)])],
    ['tm', doc('business_invitation')], ['tq1', doc('cn_business_license')], ['tq2', doc('cn_business_license')], ['vn', doc('vn_business_license')], ['qd', doc('assignment_decision')]]);
  const x = run(imgs, { visa: 'M' });
  assert.deepEqual(x.named('NGUYEN VAN A'), { 'goc:a': 'a', cv_1: 'b', thumoi: 'tm', dktq_1: 'tq1', dktq_2: 'tq2', dkvn: 'vn', qdct: 'qd' });
  assert.equal(run(imgs, { visa: 'M', owner: true }).named('NGUYEN VAN A').qdct, 'tm');
  const b = x.people.find((p) => p.name === 'LE THI B').id;
  assert.deepEqual(run(imgs, { visa: 'M', followers: [b] }).named('LE THI B'), { 'goc:b': 'b', cv_1: 'a' });
});

test('S2: hộ chiếu rồi giấy cư trú người mời; miền Bắc không có thư mời, chữ ký', () => {
  const imgs = simple([['b', doc('passport_bio', [person('holder', B)])],
    ['cutru', doc('china_residence_permit', [person('holder', A)])], ['a', doc('passport_bio', [person('holder', A)])],
    ['kh', doc('marriage_cert', [person('spouse', A), person('spouse', B)])],
    ['tm', doc('family_invitation', [person('inviter', A), person('invitee', B)], { visa_type: 'S2', invitee_relation: 'spouse' })], ['ck', doc('signature')]]);
  assert.deepEqual(run(imgs).named('LE THI B'), { 'goc:b': 'b', vo_chong: 'a', smoi_1: 'a', smoi_2: 'cutru', scm_1: 'kh', sthumoi_1: 'tm', schuki_goc: 'ck' });
  assert.deepEqual(run(imgs, { region: 'north' }).named('LE THI B'), { 'goc:b': 'b', vo_chong: 'a', smoi_1: 'a', smoi_2: 'cutru', scm_1: 'kh' });
});

test('phân tích nguyên nhân sai', () => {
  assert.equal(N.causeOf(null, 'qcm', 'qkhac'), 'manual');
  assert.equal(N.causeOf(doc('marriage_cert'), 'qcm', 'qcm'), 'order');
  assert.equal(N.causeOf(doc('marriage_cert'), 'qcm', 'duoi18_ks'), 'ai_read');
  assert.equal(N.causeOf(doc('marriage_cert'), 'qcm', 'qkhac'), 'rule');
  assert.equal(N.causeOf(doc('marriage_cert', [], { confidence: 'low' }), 'qcm', 'qkhac'), 'unclear');
});

test('lỗi thật của GPT: sai vai trò, mặt sau CCCD thành giấy cư trú, thiếu địa chỉ, visa cũ ghi loại visa', () => {
  const imgs = structuredClone(images());
  const role = (key, from, to) => imgs.find((i) => i.key === key).analysis.people.filter((p) => p.role === from).forEach((p) => { p.role = to; });
  role('khai_sinh', 'child', 'holder');
  role('cam_ket', 'guardian', 'holder');
  imgs.find((i) => i.key === 'kh_ten').analysis.people[0].role = 'holder';
  for (const i of imgs) {
    i.analysis.people.forEach((p) => { p.address = ''; });
    if (i.key.startsWith('cc_sau')) i.analysis.doc_type = 'china_residence_permit';
    if (i.key === 'visa_con') Object.assign(i.analysis, { visa_type: 'L', stay_days: 30 });
    i.analysis = normalize(i.analysis);
  }
  // không có địa chỉ thì không phân biệt được CCCD lạ, nên bỏ ảnh đó ra
  const good = run(images().filter((i) => i.key !== 'cc_la'));
  const bad = run(imgs.filter((i) => i.key !== 'cc_la'));
  assert.equal(bad.setup.visa, 'Q2');
  for (const n of ['TRAN THI LAN', 'WANG GIA AN']) assert.deepEqual(bad.named(n), good.named(n));
});

test('trang kết hôn không có tên không vào qkhac; hộ chiếu chưa rõ hạn vẫn xếp trước hộ chiếu đã hết hạn', () => {
  const imgs = structuredClone(images());
  imgs.find((i) => i.key === 'kh_trong').analysis.people = [person('spouse'), person('spouse')];
  imgs.find((i) => i.key === 'hc_me').analysis.expiry_date = '';
  imgs.find((i) => i.key === 'hc_me_cu').analysis.expiry_date = '2020-01-01';
  assert.deepEqual(run(imgs).named('WANG GIA AN'), run(images()).named('WANG GIA AN'));
});

test('chữ ký: có thư mời thì _goc, không có thì qchuki; chữ ký cắt ra đi theo đúng thư của từng người', () => {
  const noLetter = run(images().filter((i) => !i.key.startsWith('thu_')), { visa: 'Q2' }).named('TRAN THI LAN');
  assert.equal(noLetter.qchuki, 'chu_ky');
  assert.equal(noLetter.qchuki_goc, undefined);
  const imgs = images().filter((i) => i.key !== 'chu_ky');
  const id = (k) => imgs.find((i) => i.key === k).id;
  for (const [n, k] of ['thu_me', 'thu_con'].entries()) imgs.push({ id: 100 + n, key: `ky_${k}`, orig_name: `ky${n}.png`, ts: T0 + 9e6, override: {}, source: id(k), analysis: doc('signature') });
  const x = run(imgs);
  assert.equal(x.named('TRAN THI LAN').qchuki_goc, 'ky_thu_me');
  assert.equal(x.named('WANG GIA AN').qchuki_goc, 'ky_thu_con');
  const none = run(images().filter((i) => !/^(thu_|chu_ky)/.test(i.key)), { visa: 'Q2' });
  assert.equal(none.setup.inviter, none.people.find((p) => p.han === '王明').id, 'không chọn nhầm CCCD người lạ');
  const d = none.r.dossiers[0];
  const warn = (x, imgs) => N.contentWarnings(imgs, x.people, x.owners, x.setup, x.r.dossiers[0].personId, x.r.dossiers[0].items.map((i) => ({ image_id: i.imageId, slot: i.slot }))).map((w) => w.id);
  assert.ok(warn(none, images()).includes('thieu:kycccd'), 'có CCCD người mời: bảo cắt tên trên CCCD');
  const noCard = images().filter((i) => !/^(thu_|chu_ky|cc_truoc)/.test(i.key));
  assert.ok(warn(run(noCard, { visa: 'Q2' }), noCard).includes('thieu:kyxin'));
});

test('không có thư mời: tên cắt từ CCCD có ảnh của người mời thành qchuki, không _goc', () => {
  const base = images().filter((i) => !/^(thu_|chu_ky)/.test(i.key));
  const card = base.find((i) => i.key === 'cc_truoc');
  const cut = { id: 200, key: 'ten_cccd', orig_name: 'ten_cccd.png', ts: T0 + 9e6, override: {}, source: card.id, analysis: { ...doc('signature'), cut: 'id_name' } };
  const x = run([...base, cut], { visa: 'Q2' });
  cut.override = { person_id: x.setup.inviter };
  const me = run([...base, cut], { visa: 'Q2' }).named('TRAN THI LAN');
  assert.equal(me.qchuki, 'ten_cccd');
  assert.equal(me.qchuki_goc, undefined);
  // khách có gửi ảnh tự ký thì dùng ảnh đó, không dùng tên cắt từ CCCD
  const own = run([...images().filter((i) => !i.key.startsWith('thu_')), cut], { visa: 'Q2' }).named('TRAN THI LAN');
  assert.equal(own.qchuki, 'chu_ky');
  assert.equal(Object.values(own).includes('ten_cccd'), false);
  // có thư mời thì không dùng tên cắt từ CCCD
  assert.equal(Object.values(run([...images(), cut]).named('TRAN THI LAN')).includes('ten_cccd'), false);
});

test('tên thư mục: giữ nguyên thư mục gốc khách gửi, chỉ bỏ dấu', () => {
  const setup = { visa: 'Q2', days: 179, source: '' };
  const p = { id: 'p1', name: 'LE THI NHUNG' };
  assert.equal(N.folderName(setup, p, 'CHU SON-Q2-LE THI NHUNG'), 'CHU SON-Q2-LE THI NHUNG');
  assert.equal(N.folderName(setup, p, 'Chú Sơn-Q2-Lê Thị Nhung'), 'Chu Son-Q2-Le Thi Nhung');
  assert.equal(N.folderName(setup, p, ' a/b:c? '), 'a b c');
  assert.equal(N.folderName(setup, p, ''), 'LE_THI_NHUNG-Q2-179N', 'thả lẻ từng file thì vẫn tự đặt theo tên người');
});
