// Copy this file to `src/config.ts` (gitignored) and fill in real values.
//
// SECURITY NOTE (read me):
// These AWS credentials get bundled into the app binary. Do NOT reuse an admin key.
// Create a dedicated IAM user whose ONLY permission is s3:PutObject on the recordings
// prefix of the BUAYA Recordings bucket, e.g.:
//   {
//     "Effect": "Allow",
//     "Action": "s3:PutObject",
//     "Resource": "arn:aws:s3:::<RecordingsBucket>/recordings/*"
//   }
// Long-lived keys (AKIA...) are simplest. Temporary STS keys (ASIA... + sessionToken)
// also work but expire, which is bad for an installed app. See README for the safer
// presigned-URL upgrade path that keeps zero AWS keys in the binary.

export type Creds = {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string; // only for temporary STS creds (ASIA...)
};

export const CONFIG: {
  bucket: string;
  region: string;
  creds: Creds;
  users: Record<string, string>;
} = {
  // RecordingsBucket stack output (the S3 bucket name, NOT a URL).
  bucket: "buayastack-recordingsxxxxxxxx",
  region: "us-west-2",

  // IAM creds scoped to s3:PutObject on recordings/* (see note above).
  creds: {
    accessKeyId: "AKIAEXAMPLEEXAMPLE",
    secretAccessKey: "exampleSecretKeyDoNotCommitRealOnes",
    // sessionToken: "...",
  },

  // The 4 team members. Use the SAME pairs as the web BUAYA_USERS env map so the
  // recordings land under the same userId folders the web app already uses.
  users: {
    buaya: "changeme",
    megan: "changeme",
    stephane: "changeme",
    kuan: "changeme",
  },
};
