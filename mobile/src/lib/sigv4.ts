// Minimal AWS Signature Version 4 signer for a single S3 PutObject over HTTPS.
//
// Why hand-rolled instead of @aws-sdk/client-s3: the AWS SDK pulls in a large
// dependency tree and needs crypto/url polyfills in React Native. We only ever do
// ONE thing -- PUT one .wav object -- so a ~60 line signer over js-sha256 (pure JS,
// no native modules) is smaller, faster to start, and easier to audit.
//
// We use the "UNSIGNED-PAYLOAD" content hash, which AWS explicitly allows for SigV4
// over HTTPS. That means we never have to read the (multi-MB) audio file into JS just
// to hash it -- the native uploader streams the file straight off disk. Big battery win.
import { sha256 } from "js-sha256";

export type Creds = {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
};

const UNSIGNED_PAYLOAD = "UNSIGNED-PAYLOAD";

// HMAC-SHA256 returning raw bytes (number[]), so we can chain the signing-key derivation.
// js-sha256 accepts a string OR a byte array as the key, which is exactly what we need.
function hmac(key: string | number[], msg: string): number[] {
  return sha256.hmac.array(key as any, msg);
}

// RFC 3986 encoding per AWS rules: unreserved chars stay literal, everything else is
// percent-encoded. The path separator '/' is preserved between segments.
function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(
    /[!*'()]/g,
    (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase()
  );
}

// Encode an absolute S3 object path (must start with '/'), preserving the slashes.
// Exported so the URL we PUT to is byte-identical to the canonical URI we sign.
export function encodeS3Path(absolutePath: string): string {
  return absolutePath
    .split("/")
    .map((seg) => (seg ? encodeRfc3986(seg) : seg))
    .join("/");
}

// "YYYYMMDDटHHMMSSZ" in UTC -- the x-amz-date / credential-scope timestamp.
export function amzDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
    `T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`
  );
}

export type SignedPut = {
  url: string;
  headers: Record<string, string>;
};

// Build the URL + signed headers for `PUT https://{bucket}.s3.{region}.amazonaws.com/{key}`.
// `key` is the object key WITHOUT a leading slash, e.g. "recordings/buaya/1733740000000.wav".
export function signS3Put(opts: {
  region: string;
  bucket: string;
  key: string;
  contentType: string;
  creds: Creds;
  date?: Date; // injectable for tests; defaults to now
}): SignedPut {
  const { region, bucket, key, contentType, creds } = opts;
  const now = opts.date ?? new Date();
  const stamp = amzDate(now);
  const dateStamp = stamp.slice(0, 8); // YYYYMMDD

  const host = `${bucket}.s3.${region}.amazonaws.com`;
  const canonicalUri = encodeS3Path("/" + key);

  // Headers we will sign. Order is normalised below (sorted, lowercase names).
  const signed: Record<string, string> = {
    "content-type": contentType,
    host,
    "x-amz-content-sha256": UNSIGNED_PAYLOAD,
    "x-amz-date": stamp,
  };
  if (creds.sessionToken) signed["x-amz-security-token"] = creds.sessionToken;

  const names = Object.keys(signed).sort();
  const canonicalHeaders = names.map((n) => `${n}:${signed[n]}\n`).join("");
  const signedHeaders = names.join(";");

  const canonicalRequest = [
    "PUT",
    canonicalUri,
    "", // no query string
    canonicalHeaders,
    signedHeaders,
    UNSIGNED_PAYLOAD,
  ].join("\n");

  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    stamp,
    scope,
    sha256(canonicalRequest),
  ].join("\n");

  const kDate = hmac("AWS4" + creds.secretAccessKey, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, "s3");
  const kSigning = hmac(kService, "aws4_request");
  const signature = sha256.hmac(kSigning as any, stringToSign);

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${scope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  // Headers actually sent on the request. host is set by the platform from the URL,
  // but signing it is required; sending it too is harmless.
  const headers: Record<string, string> = {
    "Content-Type": contentType,
    "x-amz-content-sha256": UNSIGNED_PAYLOAD,
    "x-amz-date": stamp,
    Authorization: authorization,
  };
  if (creds.sessionToken) headers["x-amz-security-token"] = creds.sessionToken;

  return { url: `https://${host}${canonicalUri}`, headers };
}
