// Where uploaded images and audio go.
// On Railway: a Storage Bucket (private, S3-compatible). Files are served by
// redirecting /uploads/<name> to a short-lived presigned URL, so the bytes come
// straight from the bucket.
// Locally, without the bucket variables: the uploads/ folder on disk.
import fs from 'node:fs/promises';
import path from 'node:path';

const env = process.env;
export const usesBucket = Boolean(env.BUCKET && env.ACCESS_KEY_ID && env.SECRET_ACCESS_KEY);
const LINK_SECONDS = 3600; // how long a presigned link stays valid

let client;
async function s3() {
  if (!client) {
    const { S3Client } = await import('@aws-sdk/client-s3');
    client = new S3Client({
      region: env.REGION || 'auto',
      endpoint: env.ENDPOINT || undefined,
      // Railway buckets use virtual-hosted URLs; older ones may need path style.
      forcePathStyle: env.BUCKET_PATH_STYLE === 'true',
      credentials: { accessKeyId: env.ACCESS_KEY_ID, secretAccessKey: env.SECRET_ACCESS_KEY },
    });
  }
  return client;
}

// Saves the bytes and returns the site-relative URL to store in settings.
export async function saveUpload(root, key, body, contentType) {
  if (usesBucket) {
    const { PutObjectCommand } = await import('@aws-sdk/client-s3');
    await (await s3()).send(new PutObjectCommand({ Bucket: env.BUCKET, Key: key, Body: body, ContentType: contentType }));
  } else {
    const file = path.join(root, key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, body);
  }
  return '/' + key;
}

// A temporary link to a file in the bucket.
export async function presignedUrl(key) {
  const { GetObjectCommand } = await import('@aws-sdk/client-s3');
  const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner');
  return getSignedUrl(await s3(), new GetObjectCommand({ Bucket: env.BUCKET, Key: key }), { expiresIn: LINK_SECONDS });
}
export const linkSeconds = LINK_SECONDS;
