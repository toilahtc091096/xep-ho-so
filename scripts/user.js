#!/usr/bin/env node
'use strict';
// Quản lý tài khoản từ dòng lệnh. Chạy trong thư mục công cụ, dùng cùng .env và data/ với server.
//   node scripts/user.js list
//   node scripts/user.js add <tên đăng nhập> <admin|staff> [--name "Họ tên"] [--password matkhau]
//   node scripts/user.js edit <tên đăng nhập> [--username moi] [--name "Họ tên"] [--role admin|staff]
//   node scripts/user.js passwd <tên đăng nhập> [--password matkhau]
//   node scripts/user.js lock <tên đăng nhập>      |  unlock <tên đăng nhập>
//   node scripts/user.js delete <tên đăng nhập> --to <người nhận các đợt>
// Không ghi --password thì tự tạo mật khẩu ngẫu nhiên và in ra một lần.
const crypto = require('node:crypto');
const db = require('../server/db');
const auth = require('../server/auth');

const [cmd, who, ...rest] = process.argv.slice(2);
const opt = {};
const pos = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) opt[rest[i].slice(2)] = rest[++i];
  else pos.push(rest[i]);
}
const newPass = () => opt.password || crypto.randomBytes(9).toString('base64url');
const find = (u) => { const x = auth.userBy(u || ''); if (!x) throw new Error(`Không có tài khoản "${u}"`); return x; };
const show = (u, pass) => console.log(`${u.username}  ${u.name}  ${u.role}${u.active ? '' : '  (đã khoá)'}${pass && !opt.password ? `\n  Mật khẩu: ${pass}  (chỉ hiện lần này)` : ''}`);
const HELP = `Cách dùng:
  node scripts/user.js list
  node scripts/user.js add <tên đăng nhập> <admin|staff> [--name "Họ tên"] [--password matkhau]
  node scripts/user.js edit <tên đăng nhập> [--username moi] [--name "Họ tên"] [--role admin|staff]
  node scripts/user.js passwd <tên đăng nhập> [--password matkhau]
  node scripts/user.js lock <tên đăng nhập>
  node scripts/user.js unlock <tên đăng nhập>
  node scripts/user.js delete <tên đăng nhập> --to <người nhận các đợt>
admin xem và sửa được mọi đợt, hồ sơ của mọi người; staff chỉ thấy đợt của mình.`;

async function main() {
  switch (cmd) {
    case 'list':
      for (const u of db.all('SELECT u.*, (SELECT COUNT(*) FROM batches b WHERE b.user_id = u.id) n FROM users u ORDER BY u.role, u.username')) {
        console.log(`${u.username.padEnd(20)} ${u.role.padEnd(6)} ${u.active ? 'đang dùng' : 'đã khoá '}  ${String(u.n).padStart(4)} đợt  ${u.name}`);
      }
      return;
    case 'add': {
      const p = newPass();
      show(await auth.createUser({ username: who, role: pos[0] || opt.role || 'staff', name: opt.name, password: p }), p);
      return;
    }
    case 'edit':
      show(await auth.updateUser(find(who), { username: opt.username, name: opt.name, role: opt.role }));
      return;
    case 'passwd': {
      const p = newPass();
      show(await auth.updateUser(find(who), { password: p }), p);
      console.log('  Đã đăng xuất người này ở mọi máy.');
      return;
    }
    case 'lock': case 'unlock':
      show(await auth.updateUser(find(who), { active: cmd === 'unlock' }));
      return;
    case 'delete': {
      const u = find(who);
      if (!opt.to) throw new Error('Cần --to <tên đăng nhập> để nhận lại các đợt của người này');
      auth.deleteUser(u, find(opt.to));
      console.log(`Đã xoá ${u.username}. Các đợt chuyển sang ${opt.to}.`);
      return;
    }
    default:
      console.log(HELP);
      if (cmd && cmd !== 'help') process.exitCode = 1;
  }
}

main().catch((e) => { console.error(`Lỗi: ${e.message}`); process.exitCode = 1; }).finally(() => db.close());
