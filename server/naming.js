'use strict';
// Sinh tên file cho từng hồ sơ từ các giấy đã nhận diện.
// Luật: QUY_TAC_DOI_TEN_FILE.md + các điểm đã chốt trong README.md.

const RULES = require('../rules.json');
const { checkFolder, n8nGroup, slug } = require('../src/file_check.js');
const { effective, ageAt, idKey, uniq } = require('./people.js');

const Q = ['Q1', 'Q2'];
const VISIT = ['Q1', 'Q2', 'S2'];
const U18 = ['L', 'Q1', 'Q2'];
const DOC_LABEL = {
  passport_bio: 'Hộ chiếu', portrait_photo: 'Ảnh thẻ', passport_blank: 'Trang trắng hộ chiếu', residence_proof: 'CT07 / xác nhận cư trú, việc làm',
  china_visa: 'Visa Trung Quốc', china_residence_permit: 'Giấy cư trú Trung Quốc', foreign_visa: 'Visa nước khác', entry_stamp: 'Dấu xuất nhập cảnh',
  cn_id_front: 'CCCD Trung Quốc, mặt trước', cn_id_back: 'CCCD Trung Quốc, mặt sau', vn_id_front: 'CCCD Việt Nam, mặt trước', vn_id_back: 'CCCD Việt Nam, mặt sau',
  vn_household: 'Hộ khẩu Việt Nam', cn_hukou: 'Hộ khẩu Trung Quốc', marriage_cert: 'Giấy kết hôn', birth_cert: 'Giấy khai sinh', other_relationship: 'Giấy quan hệ khác',
  commitment_letter: 'Giấy cam kết', authorization_letter: 'Giấy uỷ quyền', family_invitation: 'Thư mời thăm thân', business_invitation: 'Thư mời công ty Trung Quốc',
  cn_business_license: 'Đăng ký KD công ty Trung Quốc', vn_business_license: 'Đăng ký KD công ty Việt Nam', assignment_decision: 'Quyết định công tác',
  school_invitation: 'Thư mời trường Trung Quốc', vn_school_decision: 'Quyết định cử đi học', admission_notice: 'Giấy báo nhập học', jw_form: 'JW201 / JW202',
  signature: 'Chữ ký', visa_application: 'Tờ khai visa', info_file: 'File info', other: 'Giấy khác',
};
const label = (t) => DOC_LABEL[t] || 'Chưa nhận diện';
const BASIC = ['passport_bio', 'portrait_photo', 'passport_blank', 'residence_proof', 'china_visa', 'china_residence_permit', 'foreign_visa'];

// ---------- Ô giấy (slot) ----------
// slot = phần tên không có số. Danh sách ô theo loại visa + miền lấy từ rules.json
const SLOT_OF = { duoi18_pay_south: 'duoi18_pay', qmoi_north: 'qmoi', qmoi_south: 'qmoi', smoi_north: 'smoi', smoi_south: 'smoi' };
function slotsFor(visa, region) {
  const limit = (f) => {
    const l = f.upload_limit?.[region];
    const n = l && typeof l === 'object' ? l[visa] : l;
    return typeof n === 'number' ? n : 0;
  };
  const own = RULES.files.filter((f) => f.visas.includes(visa) && f.regions.includes(region))
    .map((f) => ({ slot: SLOT_OF[f.id] || f.id, label: f.label, required: f.required, limit: limit(f), hint: f.recognize, about: aboutOwn(f, limit(f)) }));
  return [{ slot: 'basic', label: 'File cơ bản của người xin visa', required: 'yes', limit: 0, hint: 'Giữ tên gốc: hộ chiếu, ảnh thẻ, visa cũ…', about: aboutBasic(region) }, ...own,
    // không có trong rules.json; hệ thống khai visa nhận đúng 1 tên info.pdf (n8nGroup trong file_check.js)
    { slot: 'info', label: 'File info', required: 'optional', limit: 0, hint: 'Word, Excel, ảnh hoặc PDF. Tự chuyển sang PDF và đổi tên thành info.pdf. Mỗi hồ sơ 1 file',
      about: { has: ['File thông tin khai visa của khách: Word, Excel, ảnh hoặc PDF', 'Mỗi hồ sơ chỉ 1 file'], rename: 'Không cần đổi tên. Hệ thống tự chuyển sang PDF và đặt tên info.pdf.', notes: [] } }];
}

// Giải thích 1 ô cho nút (i): ô gồm giấy gì, có phải tự đổi tên không
function aboutBasic(region) {
  return {
    has: RULES.basic_files.types.map((t) => `${t.label}${t.required.includes(region) ? ' (bắt buộc)' : ' (nếu có)'}`),
    rename: 'Không cần đổi tên. Hệ thống giữ tên gốc, chỉ bỏ dấu tiếng Việt và ký tự lạ.',
    notes: ['Tên gốc có từ dễ bị hiểu nhầm (cha, me, con, thumoi…) thì hệ thống tự đổi thành giay_co_ban.', 'Hộ chiếu, giấy của người khác (người đi cùng, người thân, người mời) không để ở ô này.'],
  };
}
function aboutOwn(f, lim) {
  const req = RULES.required_values[f.required];
  const slot = SLOT_OF[f.id] || f.id;
  const many = /\\d|\[\d/.test(f.pattern); // ô có đánh số, nhận nhiều file
  const ex = many ? `${stemFor(slot, 1)}, ${stemFor(slot, 2)}…` : stemFor(slot, 1);
  return {
    has: [f.label, f.recognize && f.recognize !== f.label ? `Cách nhận ra: ${f.recognize}` : ''].filter(Boolean),
    rename: `Không cần tự đổi tên. Hệ thống tự đặt ${ex}${many ? ' theo thứ tự ảnh trong ô' : ''}. Chỉ sửa tay khi tên gợi ý sai.`,
    notes: uniq([req && `Mức cần: ${req}`, lim && `Hệ thống khai visa chỉ tải ${lim} file đầu`, lim > 1 && 'Giấy quan trọng nhất để số nhỏ nhất', f.note].filter(Boolean)),
  };
}

const FIXED_FIRST = ['tt_cha', 'tt_me', 'vo_chong', 'duoi18_pay', 'duoi18_ks', 'info']; // tờ đầu không có số
const SIGN = ['qchuki', 'schuki', 'qbaolanh'];
const M_DOCS = ['thumoi', 'dktq', 'dkvn', 'qdct'];
function stemFor(slot, n, plainSign) {
  if (slot === 'duoi18_tt' || slot === 'duoi18_dc') return `${slot}${n}`;
  if (SIGN.includes(slot)) return `${slot}${n === 1 ? '' : `_${n}`}${plainSign ? '' : '_goc'}`;
  if (FIXED_FIRST.includes(slot) && n === 1) return slot;
  return `${slot}_${n}`;
}

// Tên trống tiếp theo của 1 ô. used = các tên (không đuôi) đang có trong hồ sơ
function nextStem(slot, used, origName = '', plainSign = false) {
  const low = new Set(used.map((s) => s.toLowerCase()));
  if (slot === 'basic') {
    const base = basicStem(origName);
    for (let n = 1; ; n++) { const s = n === 1 ? base : `${base}-${n}`; if (!low.has(s.toLowerCase())) return s; }
  }
  for (let n = 1; ; n++) {
    const taken = [stemFor(slot, n), stemFor(slot, n, true), ...(n === 1 ? [slot, `${slot}_goc`, `${slot}_1`, `${slot}_1_goc`] : [])];
    if (!taken.some((t) => low.has(t.toLowerCase()))) return stemFor(slot, n, plainSign);
  }
}
// File cơ bản giữ tên gốc; tên gốc vô tình chứa từ khoá của hệ thống khai visa thì đổi sang tên trung tính
function basicStem(origName) {
  const s = slug(String(origName).replace(/\.[^.]+$/, ''));
  return n8nGroup(`${s}.jpg`) === 'general_document' && slotOfStem(s) === 'basic' ? s : 'giay_co_ban';
}
// Ô của một tên bất kỳ, để xếp nhóm sau khi người dùng tự gõ tên
function slotOfStem(stem) {
  const m = /^(duoi18_(?:pay|ks|tt|dc)|info|smoi_ruot|tt_cha|tt_me|vo_chong|con|cv|lkhac|thumoi|dktq|dkvn|qdct|fthumoi|fqddh|xnh|xjw|qmoi|qcm|qthumoi|qchuki|qbaolanh|qbl|qkhac|smoi|scm|sthumoi|schuki|skhac)(?:_?\d+)?(?:_goc)?$/i.exec(stem);
  if (!m) return 'basic';
  return m[1].toLowerCase() === 'qbl' ? 'qbaolanh' : m[1].toLowerCase();
}
const numberOf = (stem) => Number((/(\d+)(?:_goc)?$/.exec(stem) || [])[1] || 1);

// ---------- Chuẩn bị ----------
const docsOf = (images, owners) => images.map((img) => ({ ...effective(img), img, id: img.id, owner: owners[img.id] || '' }));
const byTime = (a, b) => a.img.ts - b.img.ts || a.id - b.id;
// chưa đọc được ngày hết hạn: coi như hôm nay, tức là mới hơn hộ chiếu đã hết hạn và cũ hơn hộ chiếu còn hạn
const expiry = (d) => d.expiry_date || new Date().toISOString().slice(0, 10);
const byNewest = (a, b) => expiry(b).localeCompare(expiry(a)) || byTime(b, a);
const nameOf = (people, id) => { const p = people.find((x) => x.id === id); return p ? p.name || p.han || 'người chưa rõ tên' : 'chưa rõ'; };

function isStranger(id, setup) {
  if ([...setup.applicants, ...setup.travelling, setup.inviter, setup.payer].includes(id)) return false;
  return !setup.applicants.some((a) => setup.rel[a]?.[id]) && !setup.rel[setup.inviter]?.[id];
}

// Khách gửi lại cùng một giấy: giữ ảnh gửi sau
function dropSuperseded(docs) {
  const keep = new Map();
  const old = new Set();
  for (const d of docs.slice().sort(byTime)) {
    const single = ['cn_id_front', 'cn_id_back', 'vn_id_front', 'vn_id_back', 'portrait_photo'].includes(d.doc_type);
    const pp = d.doc_type === 'passport_bio' ? idKey(d.people.find((p) => p.role === 'holder')?.passport_number) : '';
    if (!d.owner || (!single && !pp)) continue;
    const k = `${d.doc_type}|${d.owner}|${pp}`;
    if (keep.has(k)) old.add(keep.get(k).id);
    keep.set(k, d);
  }
  return old;
}

// Ảnh thẻ không ghi tên: chỉ gán khi nhóm tuổi + giới tính khớp đúng 1 người xin visa
function assignPortraits(docs, people, setup) {
  const list = setup.applicants.map((id) => people.find((p) => p.id === id)).filter(Boolean);
  for (const d of docs) {
    if (d.doc_type !== 'portrait_photo' || d.owner) continue;
    const fit = list.length === 1 ? list : list.filter((p) => {
      const age = ageAt(p.dob);
      return (!d.portrait_age || age === null || (d.portrait_age === 'child') === (age < 14)) && (!d.portrait_sex || !p.sex || d.portrait_sex === p.sex);
    });
    if (fit.length === 1) d.owner = fit[0].id;
  }
}

/** -> { dossiers: [{ personId, items: [{ imageId, slot, stem, reason }] }], unused: { [imageId]: lý do } } */
function buildAll(images, people, owners, setup) {
  const all = docsOf(images, owners);
  assignPortraits(all, people, setup);
  const old = dropSuperseded(all);
  const docs = all.filter((d) => !old.has(d.id));
  const dossiers = setup.applicants.filter((id) => people.some((p) => p.id === id))
    .map((id) => ({ personId: id, items: buildOne(docs, people, setup, id) }));
  const used = new Set(dossiers.flatMap((d) => d.items.map((i) => i.imageId)));
  const unused = {};
  for (const d of all) if (!used.has(d.id)) unused[d.id] = whyUnused(d, old, people, setup);
  return { dossiers, unused };
}

function whyUnused(d, old, people, setup) {
  if (!d.doc_type) return 'Chưa nhận diện';
  if (old.has(d.id)) return 'Bản cũ, khách đã gửi ảnh khác thay';
  if (d.doc_type === 'portrait_photo') return 'Chưa rõ ảnh thẻ của ai';
  if (d.doc_type === 'signature') return 'Chữ ký này chưa dùng, hồ sơ đã có chữ ký khác';
  if (d.doc_type === 'vn_household') return 'Hộ khẩu: cần cắt riêng từng người rồi tải lại';
  if (d.owner && isStranger(d.owner, setup)) return `${nameOf(people, d.owner)} không liên quan hồ sơ nào. Có thể gửi nhầm`;
  if (!d.owner && /_id_back$/.test(d.doc_type)) return 'Chưa rõ mặt sau này của ai';
  return 'Không có ô nào cần giấy này';
}

// ---------- 1 hồ sơ ----------
function buildOne(docs, people, setup, me) {
  const { visa, region, inviter } = setup;
  const north = region === 'north';
  const person = (id) => people.find((p) => p.id === id);
  const rel = setup.rel[me] || {};
  const relatives = (r) => Object.keys(rel).filter((id) => rel[id] === r && person(id));
  const of = (id, ...types) => docs.filter((d) => id && d.owner === id && types.includes(d.doc_type)).sort(byTime);
  const type = (...types) => docs.filter((d) => types.includes(d.doc_type)).sort(byTime);
  const names = (d, id, role) => d.people.some((p, i) => p.role === role && (person(id)?.mentions || []).includes(`${d.id}:${i}`));
  const passports = (id) => of(id, 'passport_bio').sort(byNewest);
  // giấy tuỳ thân tốt nhất để khai thông tin người thân
  const idDoc = (id) => of(id, 'cn_id_front', 'vn_id_front')[0] || passports(id)[0];

  const items = [];
  const count = {};
  const add = (slot, d, reason, plainSign) => {
    if (!d || items.some((i) => i.slot === slot && i.imageId === d.id)) return;
    const stem = slot === 'basic'
      ? nextStem('basic', items.map((i) => i.stem), d.img.orig_name)
      : stemFor(slot, (count[slot] = (count[slot] || 0) + 1), plainSign);
    items.push({ imageId: d.id, slot, stem, reason });
  };

  // File cơ bản
  for (const t of BASIC) {
    const list = t === 'passport_bio' ? passports(me) : of(me, t);
    for (const d of list) add('basic', d, `${label(t)} của ${nameOf(people, me)}`);
  }
  if (setup.applicants.length === 1) for (const d of type('passport_blank', 'residence_proof')) if (!d.owner) add('basic', d, label(d.doc_type));

  // Người thân
  for (const [r, slot, who] of [['bo', 'tt_cha', 'Bố'], ['me', 'tt_me', 'Mẹ'], ['vo_chong', 'vo_chong', 'Vợ / chồng']]) {
    const id = relatives(r)[0];
    add(slot, idDoc(id), `${who} của người xin visa: ${nameOf(people, id)}`);
  }
  relatives('con').sort((a, b) => String(person(a).dob || '9').localeCompare(String(person(b).dob || '9')))
    .forEach((id) => add('con', idDoc(id), `Con của người xin visa: ${nameOf(people, id)}`));

  // Người đi cùng
  if (['L', 'M', 'F', 'X1', 'X2'].includes(visa)) {
    for (const id of setup.travelling) if (id !== me) add('cv', passports(id)[0], `Hộ chiếu người đi cùng: ${nameOf(people, id)}`);
  }

  // Thăm thân: người mời, quan hệ, thư mời, chữ ký, giấy khác
  if (VISIT.includes(visa)) {
    const q = Q.includes(visa);
    const [moi, cm, thumoi, chuki, khac] = q ? ['qmoi', 'qcm', 'qthumoi', 'qchuki', 'qkhac'] : ['smoi', 'scm', 'sthumoi', 'schuki', 'skhac'];
    const letters = q || !north; // miền Bắc S2 không dùng thư mời, chữ ký
    const r = rel[inviter] || 'khac';

    const order = q
      ? ['cn_id_front', 'cn_id_back', 'cn_hukou', 'passport_bio', 'china_residence_permit', 'china_visa', 'foreign_visa', 'entry_stamp']
      : ['passport_bio', 'china_residence_permit', 'china_visa', 'cn_id_front', 'cn_id_back', 'entry_stamp'];
    const overflow = [];
    for (const t of order) {
      for (const d of t === 'passport_bio' ? passports(inviter) : of(inviter, t)) {
        if (north && (count[moi] || 0) >= 2) overflow.push(d);
        else add(moi, d, `${label(t)} của người mời ${nameOf(people, inviter)}`);
      }
    }

    const marriage = type('marriage_cert');
    const births = type('birth_cert');
    const special = type('other_relationship');
    let main;
    let side = [];
    if (r === 'vo_chong') main = marriage;
    else if (r === 'bo' || r === 'me') main = births.filter((d) => names(d, me, 'child'));
    else if (r === 'con') main = births.filter((d) => names(d, inviter, 'child'));
    else main = [...special, ...births, ...marriage];
    for (const d of main) {
      add(cm, d, r === 'khac' ? `${label(d.doc_type)}. Kiểm tra đây có phải giấy quan hệ trực tiếp không` : `${label(d.doc_type)}, chứng minh quan hệ với người mời`);
    }
    if (['bo', 'me', 'con'].includes(r)) {
      // đăng ký kết hôn của bố mẹ: chỉ cần trang có tên 2 người
      side = marriage.filter((d) => d.people.some((p) => p.role === 'spouse' && (p.name_latin || p.name_han)));
      if (!side.length) side = marriage;
    }

    if (letters) {
      for (const d of type('family_invitation')) {
        const unread = !d.people.some((p) => p.role === 'invitee');
        if (names(d, me, 'invitee') || (unread && setup.applicants.length === 1)) add(thumoi, d, `Thư mời ghi tên ${nameOf(people, me)}`);
      }
      // Có thư mời: chữ ký cắt từ thư, giữ nét gốc (_goc). Không có thư mời: ảnh người mời tự ký, hoặc tên cắt từ CCCD có ảnh (qchuki)
      const mine = items.filter((i) => i.slot === thumoi).map((i) => i.imageId);
      const signs = type('signature').filter((d) => !d.owner || d.owner === inviter);
      const letter = (d) => docs.find((x) => x.id === d.img.source)?.doc_type === 'family_invitation';
      const fromId = signs.filter((d) => d.cut === 'id_name').sort((a, b) => b.id - a.id);
      const cut = signs.filter((d) => mine.includes(d.img.source)).sort((a, b) => b.id - a.id);
      const sent = signs.filter((d) => d.cut !== 'id_name' && !letter(d)); // ảnh chữ ký khách gửi hoặc người làm tự cắt
      if (sent.length) for (const d of sent) add(chuki, d, mine.length ? 'Ảnh chữ ký người mời, có thư mời nên giữ nét gốc' : 'Người mời tự ký, không có thư mời', !mine.length);
      else if (cut.length) add(chuki, cut[0], 'Chữ ký cắt từ cuối thư mời. Xem lại vết cắt', false);
      else if (!mine.length) add(chuki, fromId[0], 'Không có thư mời: tên người mời cắt từ CCCD có ảnh. Xem lại vết cắt', true);
    }

    for (const d of overflow) add(khac, d, 'Giấy người mời từ tờ thứ 3 (miền Bắc)');
    if (r === 'bo' || r === 'me') {
      // kèm hộ chiếu cũ + mới của bố / mẹ còn lại, vì giấy kết hôn có thể ghi số hộ chiếu cũ
      const other = relatives(r === 'bo' ? 'me' : 'bo')[0];
      for (const d of passports(other).reverse()) add(khac, d, `Hộ chiếu của ${nameOf(people, other)}`);
      for (const d of of(other, 'visa_application')) add(khac, d, `Tờ khai visa của ${nameOf(people, other)}`);
    }
    for (const d of side) add(khac, d, 'Giấy kết hôn của bố mẹ, là giấy quan hệ phụ');
    if (r !== 'khac') for (const d of special) add(khac, d, 'Giấy quan hệ phụ');
    for (const d of type('other')) if (!d.owner || d.owner === me || d.owner === inviter) add(khac, d, 'Giấy khác');
  }

  // Dưới 18
  const age = ageAt(person(me)?.dob);
  if (age !== null && age < 18 && U18.includes(visa)) {
    const slot = (s) => (north ? 'duoi18_tt' : s);
    const births = type('birth_cert');
    const mine = births.filter((d) => names(d, me, 'child'));
    add('duoi18_pay', passports(setup.payer)[0] || idDoc(setup.payer), `Người thanh toán: ${nameOf(people, setup.payer)}`);
    add(slot('duoi18_ks'), mine[0] || births.find((d) => !d.people.some((p) => p.role === 'child')), 'Giấy khai sinh của người xin visa');
    // người đi cùng: bố / mẹ có đi trong chuyến này
    const going = [...relatives('me'), ...relatives('bo')].filter((id) => setup.travelling.includes(id));
    for (const id of going.slice(0, 2)) add(slot('duoi18_dc'), passports(id)[0] || idDoc(id), `Người đi cùng: ${nameOf(people, id)}`);
    if (going.length < 2) {
      const papers = type('commitment_letter', 'authorization_letter').filter((d) => names(d, me, 'child') || !d.people.some((p) => p.role === 'child'));
      for (const d of north ? papers : papers.slice(0, 2 - going.length)) add(slot('duoi18_dc'), d, `${label(d.doc_type)}, vì bố hoặc mẹ còn lại không đi cùng`);
    }
  }

  // M, F, X, L
  const put = (slot, t, reason) => {
    const ds = type(t);
    ds.forEach((d) => add(slot, d, reason || label(t)));
    const mine = items.filter((i) => i.slot === slot);
    if (M_DOCS.includes(slot) && mine.length === 1) mine[0].stem = slot;
  };
  const follower = setup.followers.includes(me);
  if (visa === 'M' && !follower) {
    put('thumoi', 'business_invitation'); put('dktq', 'cn_business_license'); put('dkvn', 'vn_business_license');
    if (setup.owner) put('qdct', 'business_invitation', 'Chủ doanh nghiệp: chép từ thư mời. Khai xong thì thay bằng dkvn trên trang visa');
    else put('qdct', 'assignment_decision');
  }
  if (visa === 'F' && !follower) { put('fthumoi', 'school_invitation'); put('fqddh', 'vn_school_decision'); }
  if (visa === 'X1' || visa === 'X2') { put('xnh', 'admission_notice'); put('xjw', 'jw_form'); }
  if (visa === 'L') for (const d of type('other')) if (!d.owner || d.owner === me) add('lkhac', d, 'Giấy khác');
  return items;
}

// ---------- Kiểm tra ----------
// Đối chiếu nội dung: những lỗi nhìn tên file không thấy. id ổn định để người dùng bấm bỏ qua.
// items = [{ image_id, slot }]
function contentWarnings(images, people, owners, setup, personId, items, now = new Date()) {
  const out = [];
  const add = (id, msg, imageId = 0) => { if (!out.some((w) => w.id === id)) out.push({ id, msg, imageId }); };
  const all = docsOf(images, owners);
  const docs = uniq(items.map((i) => i.image_id)).map((id) => all.find((d) => d.id === id)).filter(Boolean);
  const inSlot = (id, slot) => items.some((i) => i.image_id === id && i.slot === slot);
  const holderDob = (id) => uniq(all.filter((d) => d.doc_type === 'passport_bio' && d.owner === id).map((d) => d.people.find((p) => p.role === 'holder')?.dob));
  const applicant = people.find((p) => p.id === personId);

  for (const d of docs) {
    if (d.owner && isStranger(d.owner, setup)) add(`la:${d.id}`, `Giấy của ${nameOf(people, d.owner)}, không liên quan hồ sơ này. Có thể khách gửi nhầm`, d.id);
    if (d.doc_type !== 'passport_bio') {
      d.people.forEach((p, i) => {
        const who = people.find((x) => (x.mentions || []).includes(`${d.id}:${i}`));
        if (!who) return;
        const n = idKey(p.passport_number);
        if (n && who.passports.length && !who.passports.includes(n)) add(`hc:${d.id}:${i}`, `${label(d.doc_type)} ghi số hộ chiếu ${n}, nhưng hộ chiếu của ${nameOf(people, who.id)} là ${who.passports.join(', ')}`, d.id);
        const dobs = holderDob(who.id);
        if (dobs.length && p.dob?.length === 10 && !dobs.includes(p.dob)) add(`ns:${d.id}:${i}`, `${label(d.doc_type)} ghi ngày sinh ${p.dob}, nhưng hộ chiếu ghi ${dobs.join(', ')}`, d.id);
      });
    }
    if (d.confidence === 'low') add(`mo:${d.id}`, `AI không chắc đây là "${label(d.doc_type)}", nên xem lại`, d.id);
    if (d.doc_type === 'family_invitation' && d.visa_type && d.visa_type !== setup.visa) add(`vs:${d.id}`, `Thư mời ghi visa ${d.visa_type}, hồ sơ đang chọn ${setup.visa}`, d.id);
    if (inSlot(d.id, 'basic') && d.owner && d.owner !== personId) add(`cb:${d.id}`, `${label(d.doc_type)} của ${nameOf(people, d.owner)} đang nằm trong file cơ bản, hệ thống sẽ tưởng là của người xin visa`, d.id);
  }

  if (images.some((i) => i.analysis)) {
    const portraits = docs.filter((d) => d.doc_type === 'portrait_photo' && inSlot(d.id, 'basic'));
    if (!portraits.length) add('thieu:anh', 'Chưa có ảnh thẻ');
    if (portraits.length > 1) add('thua:anh', `Có ${portraits.length} ảnh thẻ, chỉ nên để 1`);
    const pp = docs.filter((d) => d.doc_type === 'passport_bio' && d.owner === personId && inSlot(d.id, 'basic')).sort(byNewest)[0];
    if (!pp) add('thieu:hc', 'Chưa có trang thông tin hộ chiếu của người xin visa');
    else if (pp.expiry_date) {
      const limit = new Date(now);
      limit.setMonth(limit.getMonth() + 6);
      if (new Date(pp.expiry_date) < limit) add('hh:hc', `Hộ chiếu hết hạn ngày ${pp.expiry_date}, không còn đủ 6 tháng`, pp.id);
    }
  }
  const info = items.filter((i) => i.slot === 'info');
  if (info.length > 1) add('info:nhieu', `Có ${info.length} file info, hệ thống chỉ nhận 1 file tên info.pdf`);
  const notPdf = info.find((i) => all.find((d) => d.id === i.image_id)?.img.ext !== 'pdf');
  if (notPdf) add(`info:${notPdf.image_id}`, 'File info không phải PDF. Hệ thống chỉ nhận info.pdf, file ảnh sẽ bị coi là file cơ bản', notPdf.image_id);
  const sign = Q.includes(setup.visa) ? ['qchuki', 'qbaolanh'] : setup.visa === 'S2' && setup.region === 'south' ? ['schuki'] : [];
  if (sign.length && !items.some((i) => sign.includes(i.slot))) {
    const letter = items.find((i) => /^[qs]thumoi$/.test(i.slot));
    if (letter) add('thieu:ky', 'Không tự cắt được chữ ký trên thư mời. Mở ảnh thư mời rồi bấm "Cắt ảnh"', letter.image_id);
    else {
      const card = all.find((d) => ['cn_id_front', 'vn_id_front'].includes(d.doc_type) && d.owner && d.owner === setup.inviter);
      if (card) add('thieu:kycccd', 'Không có thư mời, chưa tự cắt được tên trên CCCD người mời. Mở ảnh CCCD mặt có ảnh, bấm "Cắt ảnh", khoanh phần tên rồi chọn "Đây là chữ ký người mời"', card.id);
      else add('thieu:kyxin', 'Chưa có chữ ký người mời, không có thư mời và không có CCCD mặt có ảnh của người mời. Xin người mời gửi CCCD hoặc ký tên trên giấy trắng rồi chụp gửi');
    }
  }
  const age = ageAt(applicant?.dob, now);
  if (age !== null && age < 18) {
    if (setup.visa === 'S2') add('s2:18', 'Visa S2 không có bộ giấy dưới 18. Hỏi người phụ trách');
    if (U18.includes(setup.visa) && !items.some((i) => i.slot.startsWith('duoi18'))) add('thieu:18', 'Người xin visa dưới 18 tuổi nhưng chưa có giấy duoi18_ nào');
  }
  for (const s of slotsFor(setup.visa, setup.region)) {
    const n = items.filter((i) => i.slot === s.slot).length;
    // qcm / scm miền Bắc và duoi18 đã có checkFolder báo
    if (s.limit && n > s.limit && !/^(duoi18|[qs]cm)/.test(s.slot)) add(`gh:${s.slot}:${n}`, `${s.slot}: hệ thống chỉ tải ${s.limit} file đầu, đang có ${n}`);
  }
  return out;
}

// files = [{ rel, size }]
function checkNames(files, setup) {
  return checkFolder(files, { visa: setup.visa, house: setup.region === 'north' ? 'HAI' : 'TAI', relation: setup.inviter });
}

// dir = tên thư mục gốc khách gửi: giữ nguyên, chỉ bỏ dấu. Không có thì tự đặt theo tên người
function folderName(setup, person, dir) {
  const kept = cleanFolder(dir);
  if (kept) return kept;
  const name = person.name ? slug(person.name).toUpperCase() : person.id;
  return [setup.source && slug(setup.source), name, setup.visa, setup.days && `${setup.days}N`].filter(Boolean).join('-');
}
// Bỏ dấu tiếng Việt, bỏ ký tự Windows / R2 không cho trong tên thư mục. Giữ hoa thường, khoảng trắng, gạch ngang
function cleanFolder(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '').slice(0, 120);
}

// ---------- Phân tích vì sao sai ----------
const SLOT_TYPES = {
  basic: BASIC, qcm: ['marriage_cert', 'birth_cert', 'other_relationship'], scm: ['marriage_cert', 'birth_cert', 'other_relationship'],
  qthumoi: ['family_invitation'], sthumoi: ['family_invitation'], qchuki: ['signature'], schuki: ['signature'], qbaolanh: ['signature'],
  duoi18_ks: ['birth_cert'], thumoi: ['business_invitation'], dktq: ['cn_business_license'], dkvn: ['vn_business_license'],
  qdct: ['assignment_decision', 'business_invitation'], fthumoi: ['school_invitation'], fqddh: ['vn_school_decision'],
  xnh: ['admission_notice'], xjw: ['jw_form'], cv: ['passport_bio'],
  qmoi: ['cn_id_front', 'cn_id_back', 'cn_hukou', 'passport_bio', 'china_residence_permit', 'china_visa', 'foreign_visa', 'entry_stamp'],
  smoi: ['cn_id_front', 'cn_id_back', 'passport_bio', 'china_residence_permit', 'china_visa', 'entry_stamp'],
};
// ai_read: AI đọc sai loại giấy | unclear: ảnh khó đọc | order: đúng ô, sai số | rule: đọc đúng nhưng xếp sai | manual: không có AI
function causeOf(analysis, slotFrom, slotTo) {
  if (!analysis) return 'manual';
  if (slotTo && slotFrom === slotTo) return 'order';
  if (analysis.confidence === 'low') return 'unclear';
  const ok = SLOT_TYPES[slotTo];
  return ok && !ok.includes(analysis.doc_type) ? 'ai_read' : 'rule';
}

module.exports = { DOC_LABEL, label, slotsFor, nextStem, stemFor, slotOfStem, numberOf, buildAll, contentWarnings, checkNames, folderName, cleanFolder, causeOf, nameOf };
