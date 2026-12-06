'use strict';
const fs = require('node:fs/promises');
const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, ListObjectsV2Command } = require('@aws-sdk/client-s3');
const cfg = require('./config');

const c = cfg.r2;
// thiếu key chung (không tính bucket, vì mỗi nhà 1 bucket)
const missing = () => [['R2_ACCOUNT_ID', c.endpoint], ['R2_ACCESS_KEY_ID', c.accessKeyId], ['R2_SECRET_ACCESS_KEY', c.secretAccessKey]]
  .filter(([, v]) => !v).map(([k]) => k);
// nhà '' = bucket chung R2_BUCKET (đợt cũ, hoặc khi chưa cấu hình nhà nào)
const bucketOf = (house) => (house ? c.houses.find((x) => x.id === house)?.bucket || '' : c.bucket);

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
      : code === 'NoSuchBucket' ? `Không có bucket "${cmd.input.Bucket}"`
        : /AccessDenied|Forbidden/.test(code) || e.$metadata?.httpStatusCode === 403 ? 'Key R2 không có quyền đọc và ghi bucket này'
          : `R2 báo lỗi: ${code || e.message}`;
    throw Object.assign(new Error(msg), { status: 502 });
  }
}

const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf' };
module.exports = {
  missing,
  bucketOf,
  MIME,
  folderKey: (folder) => `${c.prefix}${folder}/`,
  put: async (bucket, key, file, ext) => send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: await fs.readFile(file), ContentType: MIME[ext] })),
  del: (bucket, key) => send(new DeleteObjectCommand({ Bucket: bucket, Key: key })),
  get: (bucket, key) => send(new GetObjectCommand({ Bucket: bucket, Key: key })),
  list: async (bucket, prefix) => (await objects(bucket, prefix)).map((o) => o.key),
  objects,
};
// mọi file dưới 1 thư mục: { key, size, modified }
async function objects(bucket, prefix) {
  const out = [];
  let token;
  do {
    const r = await send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }));
    out.push(...(r.Contents || []).map((o) => ({ key: o.Key, size: Number(o.Size) || 0, modified: o.LastModified ? new Date(o.LastModified).getTime() : 0 })));
    token = r.IsTruncated ? r.NextContinuationToken : undefined;
  } while (token);
  return out;
}
