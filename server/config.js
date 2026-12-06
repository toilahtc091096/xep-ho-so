'use strict';
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
// Biến đã có sẵn trong môi trường được ưu tiên hơn .env
if (!process.env.NO_DOTENV && fs.existsSync(path.join(ROOT, '.env'))) process.loadEnvFile(path.join(ROOT, '.env'));

const env = (k, d = '') => (process.env[k] === undefined || process.env[k] === '' ? d : process.env[k].trim());

let prefix = env('R2_PREFIX').replace(/^\/+/, '');
if (prefix && !prefix.endsWith('/')) prefix += '/';

// OPENAI_PRICE=đầu vào,đọc cache,ghi cache,đầu ra (USD cho 1 triệu token)
const parts = env('OPENAI_PRICE').split(',').map((x) => Number(x));
const prices = env('OPENAI_PRICE') && parts.length === 4 && parts.every((x) => x >= 0) ? parts : null;
if (env('OPENAI_PRICE') && !prices) console.log('OPENAI_PRICE trong .env sai dạng, cần 4 số cách nhau bằng dấu phẩy. Đang dùng bảng giá có sẵn.');

module.exports = {
  root: ROOT,
  port: Number(env('PORT', '3000')),
  host: env('HOST', '127.0.0.1'),
  cookieSecure: env('COOKIE_SECURE', '0') === '1',
  dataDir: path.resolve(ROOT, env('DATA_DIR', './data')),
  adminUser: env('ADMIN_USER', 'admin').toLowerCase(),
  adminPassword: env('ADMIN_PASSWORD'),
  openai: {
    key: env('OPENAI_API_KEY'),
    model: env('OPENAI_MODEL', 'gpt-6-luna'),
    price: prices,
    baseUrl: env('OPENAI_BASE_URL', 'https://api.openai.com/v1').replace(/\/$/, ''),
  },
  usdVnd: Number(env('USD_VND')) > 0 ? Number(env('USD_VND')) : 26230,
  r2: {
    account: env('R2_ACCOUNT_ID'),
    accessKeyId: env('R2_ACCESS_KEY_ID'),
    secretAccessKey: env('R2_SECRET_ACCESS_KEY'),
    bucket: env('R2_BUCKET'),
    // R2_ENDPOINT: chỉ cần khi bucket ở vùng riêng (EU…) hoặc để chạy thử
    endpoint: env('R2_ENDPOINT') || (env('R2_ACCOUNT_ID') ? `https://${env('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com` : ''),
    prefix,
  },
};
