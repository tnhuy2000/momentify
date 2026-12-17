// Explicit developer-only test. Writes two random tiny test objects and cleans up.
import { randomUUID } from 'node:crypto';
import {
  S3Client,
  PutObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  CopyObjectCommand,
  GetObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { buildStorageConfig } from '../src/modules/media/storage/storage.config.ts';

let client;
let config;
const key = 'temporary/storage-smoke/' + randomUUID() + '.png';
const publicKey = 'temporary/storage-smoke/' + randomUUID() + '.png';
const attempted = [];
function check(condition, message) {
  if (!condition) throw new Error(message);
}
function safeError(error) {
  // Do not print credentials, signed URLs, request headers or raw SDK responses.
  const name =
    typeof error?.name === 'string' && /^[a-zA-Z0-9_]+$/.test(error.name)
      ? error.name
      : 'Error';
  return (
    name +
    (error?.$metadata?.httpStatusCode
      ? ' HTTP ' + error.$metadata.httpStatusCode
      : '')
  );
}
try {
  config = buildStorageConfig((name) => process.env[name]);
  client = new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    maxAttempts: 3,
  });
  const body = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jYJkAAAAASUVORK5CYII=',
    'base64',
  );
  attempted.push({ Bucket: config.privateBucket, Key: key });
  await client.send(
    new PutObjectCommand({
      Bucket: config.privateBucket,
      Key: key,
      Body: body,
      ContentType: 'image/png',
      ContentLength: body.length,
      CacheControl: 'private, no-store',
      IfNoneMatch: '*',
    }),
  );
  console.log('PASS private PutObject');

  const head = await client.send(
    new HeadObjectCommand({ Bucket: config.privateBucket, Key: key }),
  );
  check(
    head.ContentLength === body.length && head.ContentType === 'image/png',
    'Private HEAD mismatch',
  );
  console.log('PASS private HeadObject');

  const signed = await getSignedUrl(
    client,
    new GetObjectCommand({ Bucket: config.privateBucket, Key: key }),
    { expiresIn: 60 },
  );
  const response = await fetch(signed, {
    signal: AbortSignal.timeout(15000),
    redirect: 'error',
  });
  check(response.ok, 'Signed GET HTTP error');
  const fetched = Buffer.from(await response.arrayBuffer());
  check(fetched.equals(body), 'Signed GET data mismatch');
  console.log('PASS signed private GET');

  attempted.push({ Bucket: config.publicBucket, Key: publicKey });
  await client.send(
    new CopyObjectCommand({
      Bucket: config.publicBucket,
      Key: publicKey,
      CopySource: config.privateBucket + '/' + key,
      MetadataDirective: 'REPLACE',
      ContentType: 'image/png',
      CacheControl: 'public, max-age=300',
    }),
  );
  const copy = await client.send(
    new HeadObjectCommand({ Bucket: config.publicBucket, Key: publicKey }),
  );
  check(
    copy.ContentLength === body.length && copy.ContentType === 'image/png',
    'Copy HEAD mismatch',
  );
  console.log('PASS copy to public bucket and HeadObject');
} catch (error) {
  process.exitCode = 1;
  console.error('FAIL storage smoke:', safeError(error));
  if (!config)
    console.error('Check required storage variables in .env (see README).');
} finally {
  if (client) {
    for (const ref of attempted.reverse()) {
      try {
        await client.send(new DeleteObjectCommand(ref));
        console.log('PASS cleanup DeleteObject');
      } catch (error) {
        process.exitCode = 1;
        // Random test keys are safe to report to allow manual cleanup.
        console.error('FAIL cleanup:', safeError(error), 'test key:', ref.Key);
      }
    }
    client.destroy();
  }
}
