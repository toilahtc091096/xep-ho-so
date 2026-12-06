'use strict';
// Một đợt ảnh giả, cùng cấu trúc với 2 hồ sơ mẫu: vợ và con được chồng / bố (người Trung Quốc) mời, visa Q2.
// Tên và số giấy tờ đều bịa.
const T0 = 1796306900000;
const person = (role, p = {}) => ({ role, name_latin: '', name_han: '', dob: '', sex: '', nationality: '', id_number: '', passport_number: '', address: '', ...p });
const doc = (doc_type, people = [], extra = {}) => ({
  doc_type, people, visa_type: '', stay_days: 0, invitee_relation: '', issuing_authority: '', issue_date: '', expiry_date: '',
  portrait_age: '', portrait_sex: '', signature_clear: null, confidence: 'high', summary: '', ...extra,
});

const LAN = { name_latin: 'TRẦN THỊ LAN', dob: '1990-02-27', sex: 'F', nationality: 'VNM' };
const AN = { name_latin: 'WANG GIA AN', dob: '2023-01-09', sex: 'M', nationality: 'VNM' };
const WANG = { name_han: '王明', dob: '1991-07-21', sex: 'M', nationality: 'CHN', id_number: '450324199107210000', address: '广西全州县某乡某村1号' };
const LETTER = { visa_type: 'Q2', stay_days: 60 };

const DOCS = {
  anh_me: doc('portrait_photo', [], { portrait_age: 'adult', portrait_sex: 'F' }),
  anh_con: doc('portrait_photo', [], { portrait_age: 'child', portrait_sex: 'M' }),
  hc_me: doc('passport_bio', [person('holder', { ...LAN, passport_number: 'E01000001' })], { expiry_date: '2034-05-08' }),
  hc_con: doc('passport_bio', [person('holder', { ...AN, passport_number: 'P03000002' })], { expiry_date: '2029-05-12' }),
  hc_me_cu: doc('passport_bio', [person('holder', { ...LAN, passport_number: 'B9000003' })], { expiry_date: '2024-10-10' }),
  visa_con: doc('china_visa', [person('holder', { name_latin: 'GIA AN WANG', dob: '2023-01-09', passport_number: 'P03000002' })]),
  visa_me: doc('china_visa', [person('holder', { name_latin: 'THI LAN TRAN', dob: '1990-02-27', passport_number: 'E01000001' })]),
  kh_bia: doc('marriage_cert'),
  kh_trong: doc('marriage_cert'),
  kh_ten: doc('marriage_cert', [person('spouse', { name_latin: 'TRAN THI LAN', dob: '1990-02-27', sex: 'F', passport_number: 'B9000003' }), person('spouse', { name_han: '王明', dob: '1991-07-21', id_number: WANG.id_number })]),
  kh_dau: doc('marriage_cert'),
  khai_sinh: doc('birth_cert', [person('child', AN), person('mother', LAN), person('father', { name_latin: 'WANG MING', dob: '1991-07-21', sex: 'M' })]),
  thu_con: doc('family_invitation', [person('inviter', { name_han: '王明', id_number: WANG.id_number, address: WANG.address }), person('invitee', { name_latin: 'WANG GIA AN', dob: '2023-01-09', passport_number: 'E03000002' })], { ...LETTER, invitee_relation: 'child' }),
  thu_me: doc('family_invitation', [person('inviter', { name_han: '王明', id_number: WANG.id_number, address: WANG.address }), person('invitee', { name_latin: 'TRAN THI LAN', dob: '1990-02-27', passport_number: 'E01000001' })], { ...LETTER, invitee_relation: 'spouse' }),
  hc_wang: doc('passport_bio', [person('holder', { name_latin: 'WANG, MING', name_han: '王明', dob: '1991-07-21', sex: 'M', nationality: 'CHN', passport_number: 'EJ4000004' })], { expiry_date: '2031-04-01' }),
  cc_sau_cu: doc('cn_id_back', [], { issuing_authority: '全州县公安局' }),
  cc_la: doc('cn_id_front', [person('holder', { name_han: '刘某', dob: '1990-08-09', sex: 'M', id_number: '360427199008090000', address: '江西省庐山市某镇' })]),
  cam_ket: doc('commitment_letter', [person('guardian', { ...LAN, passport_number: 'E01000001' }), person('child', { ...AN, passport_number: 'P03000002' })]),
  chu_ky: doc('signature', [], { signature_clear: true }),
  cc_sau: doc('cn_id_back', [], { issuing_authority: '全州县公安局' }),
  cc_truoc: doc('cn_id_front', [person('holder', WANG)]),
  to_khai: doc('visa_application', [person('holder', { ...LAN, passport_number: 'E01000001' })]),
};

const images = (names = Object.keys(DOCS)) => names.map((n) => {
  const i = Object.keys(DOCS).indexOf(n);
  return { id: i + 1, key: n, orig_name: `${T0 + i * 100}_7194049581152294478_g3246265889873281941_${n.replace(/_/g, '')}.jpg`, ts: T0 + i * 100, analysis: DOCS[n], override: {} };
});
module.exports = { DOCS, images, doc, person, T0 };
