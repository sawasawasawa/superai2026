// LOCAL CONFIG -- gitignored. This placeholder lets the app build out of the box.
// Replace every value below with real ones (see config.example.ts for the security note).
export type Creds = {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
};

export const CONFIG: {
  bucket: string;
  region: string;
  creds: Creds;
  users: Record<string, string>;
} = {
  bucket: "buayastack-recordingsxxxxxxxx",
  region: "us-west-2",
  creds: {
    accessKeyId: "AKIAEXAMPLEEXAMPLE",
    secretAccessKey: "exampleSecretKeyDoNotCommitRealOnes",
  },
  users: {
    buaya: "changeme",
    megan: "changeme",
    stephane: "changeme",
    kuan: "changeme",
  },
};
