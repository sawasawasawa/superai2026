const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

const s3 = new S3Client({});
const json = (code, obj) => ({ statusCode: code, headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj) });

// POST /upload-url { userId, ts, ext? } -> { url, key, expiresIn }
//
// Presigned PUT for a recording so clients never hold AWS credentials (the native app's upload
// path; the web recorder's temp-creds approach predates this). The key shape is the pipeline
// contract: recordings/{userId}/{ts}.{ext} triggers transcribe-batch -> analyze on upload.
const EXT = { wav: 'audio/wav', m4a: 'audio/mp4', mp4: 'audio/mp4', ogg: 'audio/ogg', webm: 'audio/webm', flac: 'audio/flac' };

exports.handler = async (event) => {
  let body = {};
  try { body = event.body ? JSON.parse(event.body) : {}; } catch {}
  const userId = String(body.userId || '').trim();
  const ts = Number(body.ts || 0);
  const ext = String(body.ext || 'm4a').toLowerCase();
  if (!userId || !ts) return json(400, { error: 'userId and ts required' });
  if (!EXT[ext]) return json(400, { error: `ext must be one of ${Object.keys(EXT).join(', ')}` });

  const key = `recordings/${userId}/${ts}.${ext}`;
  const expiresIn = 900; // 15 min to finish the upload
  const url = await getSignedUrl(
    s3,
    new PutObjectCommand({ Bucket: process.env.RECORDINGS_BUCKET, Key: key, ContentType: EXT[ext] }),
    { expiresIn },
  );
  return json(200, { url, key, contentType: EXT[ext], expiresIn });
};
