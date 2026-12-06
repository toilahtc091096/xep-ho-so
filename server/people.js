'use strict';
// Gộp những người được nhắc tới trên các giấy thành danh sách người, và suy ra quan hệ giữa họ.
// Không gọi AI ở đây: cùng dữ liệu đầu vào luôn ra cùng kết quả.

const { slug } = require('../src/file_check.js');

const latinKey = (s) => slug(String(s || '').replace(/[^\p{Script=Latin}\p{M}\s]/gu, ' ')).toUpperCase()
  .split('_').filter((t) => t && t !== 'FILE').sort().join(' ');
const hanKey = (s) => (String(s || '').match(/\p{Script=Han}/gu) || []).join('');
const idKey = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const dobOk = (a, b) => !a || !b || a.startsWith(b) || b.startsWith(a);
const uniq = (a) => [...new Set(a.filter(Boolean))];

// Sửa các lỗi GPT hay mắc mà nhìn vào là biết chắc. Không đổi thứ tự people (danh sách người nhắc tới theo vị trí)
function normalize(a, override = {}) {
  if (!a) return a;
  const r = { ...a, people: (a.people || []).map((p) => ({ ...p })) };
  const named = r.people.some((p) => p.name_latin || p.name_han);
  // giấy cư trú luôn có tên người; không có tên mà do công an TQ cấp thì là mặt sau CCCD
  if (r.doc_type === 'china_residence_permit' && !named && /公安/.test(r.issuing_authority || '')) r.doc_type = 'cn_id_back';
  const t = override.doc_type || r.doc_type;
  const has = (role) => r.people.some((p) => p.role === role);
  const turn = (from, to) => { const p = r.people.find((x) => x.role === from && (x.name_latin || x.name_han)); if (p) p.role = to; };
  if (t === 'birth_cert' && !has('child')) turn('holder', 'child');
  if (t === 'marriage_cert') for (const from of ['holder', 'other']) if (r.people.filter((p) => p.role === 'spouse').length < 2) turn(from, 'spouse');
  if (['commitment_letter', 'authorization_letter'].includes(t) && !has('guardian')) turn('holder', 'guardian');
  // loại visa đang xin chỉ lấy từ thư mời, không lấy từ visa cũ
  if (t !== 'family_invitation') { r.visa_type = ''; r.stay_days = 0; }
  return r;
}

// Loại giấy sau khi áp phần người dùng sửa tay
function effective(img) {
  const a = img.analysis || {};
  const o = img.override || {};
  return { ...a, people: a.people || [], doc_type: o.doc_type || a.doc_type || '' };
}

const ID_DOCS = ['passport_bio', 'cn_id_front', 'vn_id_front', 'china_visa', 'china_residence_permit', 'foreign_visa'];

function buildPeople(images, old = []) {
  const ms = [];
  for (const img of images) {
    const d = effective(img);
    d.people.forEach((p, i) => {
      const m = {
        ref: `${img.id}:${i}`, d, p, latin: latinKey(p.name_latin), han: hanKey(p.name_han || p.name_latin),
        pp: idKey(p.passport_number), id: idKey(p.id_number), dob: p.dob || '',
      };
      if (m.latin || m.han || m.pp || m.id) ms.push(m);
    });
  }
  const parent = ms.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const same = (a, b) => (a.id.length >= 8 && a.id === b.id) || (a.pp.length >= 7 && a.pp === b.pp)
    || (dobOk(a.dob, b.dob) && ((a.latin.includes(' ') && a.latin === b.latin) || (a.han.length >= 2 && a.han === b.han)));
  for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) if (same(ms[i], ms[j])) parent[find(j)] = find(i);

  const groups = new Map();
  ms.forEach((m, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(m); });

  let next = Math.max(0, ...old.map((p) => Number(String(p.id).slice(1)) || 0)) + 1;
  const taken = new Set();
  const people = [...groups.values()].map((g) => {
    // giữ id cũ để lựa chọn của người dùng không bị mất khi thêm ảnh
    const refs = g.map((m) => m.ref);
    const prev = old.filter((p) => !p.manual && !taken.has(p.id))
      .map((p) => [p, p.mentions.filter((r) => refs.includes(r)).length]).filter((x) => x[1]).sort((a, b) => b[1] - a[1])[0]?.[0];
    const id = prev ? prev.id : `p${next++}`;
    taken.add(id);
    // ưu tiên giấy tuỳ thân khi lấy tên, ngày sinh
    const best = g.slice().sort((a, b) => Number(ID_DOCS.includes(b.d.doc_type)) - Number(ID_DOCS.includes(a.d.doc_type)));
    const pick = (f) => best.map(f).find(Boolean) || '';
    const latin = pick((m) => m.latin && m.p.name_latin);
    const auto = {
      name: latin ? slug(latin).replace(/[_-]+/g, ' ').toUpperCase() : '',
      han: pick((m) => m.han), dob: pick((m) => (m.dob.length === 10 ? m.dob : '')) || pick((m) => m.dob),
      sex: pick((m) => m.p.sex), nationality: pick((m) => m.p.nationality),
    };
    return {
      id, ...auto, ...(prev?.edit || {}), edit: prev?.edit || {}, mentions: refs,
      passports: uniq(g.filter((m) => m.d.doc_type === 'passport_bio').map((m) => m.pp)),
      addresses: uniq(g.map((m) => m.p.address)), roles: uniq(g.map((m) => m.p.role)),
    };
  });
  return [...people, ...old.filter((p) => p.manual)];
}

// Chủ của từng giấy: { [imageId]: personId }
function ownersOf(images, people) {
  const by = (ref) => people.find((p) => (p.mentions || []).includes(ref))?.id || '';
  const out = {};
  for (const img of images) {
    const i = effective(img).people.findIndex((p) => p.role === 'holder');
    out[img.id] = img.override?.person_id || (i >= 0 ? by(`${img.id}:${i}`) : '');
  }
  // Mặt sau CCCD không có tên: khớp cơ quan cấp (全州县公安局) với địa chỉ (广西全州县…), không được thì lấy ảnh mặt trước gần nhất
  const pairs = { cn_id_back: 'cn_id_front', vn_id_back: 'vn_id_front' };
  for (const img of images) {
    const t = effective(img).doc_type;
    if (out[img.id] || !pairs[t]) continue;
    const area = hanKey(img.analysis?.issuing_authority).replace(/公安.*$/, '');
    const addr = (p) => (p?.addresses || []).map(hanKey).filter(Boolean);
    const match = area.length >= 2 ? people.filter((p) => addr(p).some((a) => a.includes(area))) : [];
    if (match.length === 1) { out[img.id] = match[0].id; continue; }
    // người có địa chỉ ở nơi khác thì loại; người chưa đọc được địa chỉ thì vẫn có thể là chủ
    const maybe = (p) => (match.length ? match.includes(p) : area.length < 2 || !addr(p).length);
    const fronts = images.filter((x) => effective(x).doc_type === pairs[t] && out[x.id] && maybe(people.find((p) => p.id === out[x.id])));
    const near = fronts.sort((a, b) => Math.abs(a.ts - img.ts) - Math.abs(b.ts - img.ts))[0];
    if (near) out[img.id] = out[near.id];
  }
  return out;
}

function ageAt(dob, now = new Date()) {
  const m = /^(\d{4})(?:-(\d\d))?(?:-(\d\d))?/.exec(dob || '');
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2] || 1), Number(m[3] || 1)];
  const before = now.getMonth() + 1 < mo || (now.getMonth() + 1 === mo && now.getDate() < d);
  return now.getFullYear() - y - (before ? 1 : 0);
}

// rel[a][b] = b là gì của a: 'vo_chong' | 'bo' | 'me' | 'con' | 'khac'
function buildRelations(images, people) {
  const rel = {};
  const set = (a, b, r) => {
    if (!a || !b || a === b) return;
    rel[a] = rel[a] || {};
    if (!rel[a][b] || rel[a][b] === 'khac') rel[a][b] = r;
  };
  const parentOf = (id) => (people.find((p) => p.id === id)?.sex === 'F' ? 'me' : 'bo');
  for (const img of images) {
    const d = effective(img);
    const who = (role) => d.people
      .map((p, i) => (p.role === role ? people.find((x) => (x.mentions || []).includes(`${img.id}:${i}`))?.id : ''))
      .filter(Boolean);
    const [s1, s2] = who('spouse');
    set(s1, s2, 'vo_chong'); set(s2, s1, 'vo_chong');
    for (const c of who('child')) {
      for (const f of who('father')) { set(c, f, 'bo'); set(f, c, 'con'); }
      for (const m of who('mother')) { set(c, m, 'me'); set(m, c, 'con'); }
    }
    for (const inv of who('inviter')) for (const ee of who('invitee')) {
      const r = d.invitee_relation;
      if (r === 'spouse') { set(inv, ee, 'vo_chong'); set(ee, inv, 'vo_chong'); }
      else if (r === 'child') { set(inv, ee, 'con'); set(ee, inv, parentOf(inv)); }
      else if (r === 'parent') { set(ee, inv, 'con'); set(inv, ee, parentOf(ee)); }
      else if (r) { set(ee, inv, 'khac'); set(inv, ee, 'khac'); }
    }
  }
  return rel;
}

// Lựa chọn mặc định cho màn hình xác nhận
function defaultSetup(images, people, owners) {
  const ds = images.map((i) => ({ ...effective(i), id: i.id }));
  const get = (id) => people.find((p) => p.id === id);
  const ownerOf = (type) => uniq(ds.filter((d) => d.doc_type === type).map((d) => owners[d.id]));
  const role = (r) => people.filter((p) => (p.roles || []).includes(r)).map((p) => p.id);
  const invitees = role('invitee');
  const applicants = invitees.length ? invitees : ownerOf('passport_bio').filter((id) => !/^(CHN|CN|CHINA|中国|TRUNG)/i.test(get(id)?.nationality || ''));
  const guardians = role('guardian');
  const rel = buildRelations(images, people);
  // không có thư mời: chọn người Trung Quốc có quan hệ với người xin visa, rồi mới tới người có CCCD Trung Quốc
  const chinese = uniq([...ownerOf('cn_id_front'), ...ownerOf('passport_bio')]).filter((id) => !applicants.includes(id));
  const related = chinese.find((id) => applicants.some((a) => rel[a]?.[id]));
  const adults = applicants.filter((id) => { const a = ageAt(get(id)?.dob); return a === null || a >= 18; });
  return {
    visa: ds.find((d) => d.visa_type)?.visa_type || '', region: 'south', source: '',
    days: Number(ds.find((d) => d.stay_days)?.stay_days) || 0,
    applicants, inviter: role('inviter')[0] || related || chinese[0] || '',
    travelling: uniq([...applicants, ...guardians]), payer: guardians[0] || adults[0] || '',
    owner: false, followers: [], rel,
  };
}

module.exports = { normalize, effective, buildPeople, ownersOf, buildRelations, defaultSetup, ageAt, idKey, uniq };
