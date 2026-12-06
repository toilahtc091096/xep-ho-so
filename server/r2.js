'use strict';
const fs = require('node:fs/promises');
const { S3Client, PutObjectCommand, DeleteObjectCommand, ListObjectsV2Command } = require('@aws-sdk/client-s3');
const cfg = require('./config');

const c = cfg.r2;
const missing = () => [['R2_ACCOUNT_ID', c.endpoint], ['R2_ACCESS_KEY_ID', c.accessKeyId], ['R2_SECRET_ACCESS_KEY', c.secretAccessKey], ['R2_BUCKET', c.bucket]]
  .filter(([, v]) => !v).map(([k]) => k);

let client;
async function send(cmd) {
  const m = missing();
  if (m.length) throw Object.assign(new Error(`Chưa điền ${m.join(', ')} trong .env`), { status: 400 });
  client = client || new S3Client({
    region: 'auto', endpoint: c.endpoint, forcePathStyle: true, maxAttempts: 3,
    credentials: { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey },
    requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
  });
  try { return await client.send(cmd); } catch (e) {
    const code = e.name || '';
    const msg = /SignatureDoesNotMatch|InvalidAccessKeyId|Unauthorized/.test(code) ? 'Key R2 không đúng'
      : code === 'NoSuchBucket' ? `Không có bucket "${c.bucket}"`
        : /AccessDenied|Forbidden/.test(code) || e.$metadata?.httpStatusCode === 403 ? 'Key R2 không có quyền đọc và ghi bucket này'
          : `R2 báo lỗi: ${code || e.message}`;
    throw Object.assign(new Error(msg), { status: 502 });
  }
}

const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf' };
module.exports = {
  missing,
  MIME,
  folderKey: (folder) => `${c.prefix}${folder}/`,
  put: async (key, file, ext) => send(new PutObjectCommand({ Bucket: c.bucket, Key: key, Body: await fs.readFile(file), ContentType: MIME[ext] })),
  del: (key) => send(new DeleteObjectCommand({ Bucket: c.bucket, Key: key })),
  async list(prefix) {
    const keys = [];
    let token;
    do {
      const r = await send(new ListObjectsV2Command({ Bucket: c.bucket, Prefix: prefix, ContinuationToken: token }));
      keys.push(...(r.Contents || []).map((o) => o.Key));
      token = r.IsTruncated ? r.NextContinuationToken : undefined;
    } while (token);
    return keys;
  },
};
