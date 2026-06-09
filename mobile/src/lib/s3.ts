// Upload one recorded .wav to S3 at recordings/{userId}/{sessionTs}.wav using a
// native binary PUT (expo-file-system). The file streams straight off disk -- we never
// load it into JS -- so even a long recording uploads with minimal CPU/RAM.
//
// The key format is load-bearing: transcribe-batch.js matches ^recordings/(.+)/(\d+)\.wav$
// and the Recordings bucket only fires ObjectCreated for prefix 'recordings/' + suffix '.wav'.
import * as FileSystem from "expo-file-system";
import { signS3Put } from "./sigv4";
import { CONFIG } from "../config";

export function recordingKey(userId: string, sessionTs: number): string {
  return `recordings/${userId}/${sessionTs}.wav`;
}

// PUT the file at `fileUri` to recordings/{userId}/{sessionTs}.wav. Throws on non-2xx.
export async function uploadWav(
  fileUri: string,
  userId: string,
  sessionTs: number
): Promise<string> {
  const key = recordingKey(userId, sessionTs);
  const { url, headers } = signS3Put({
    region: CONFIG.region,
    bucket: CONFIG.bucket,
    key,
    contentType: "audio/wav",
    creds: CONFIG.creds,
  });

  const res = await FileSystem.uploadAsync(url, fileUri, {
    httpMethod: "PUT",
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers,
  });

  if (res.status < 200 || res.status >= 300) {
    // S3 returns an XML error body; include a snippet to make failures debuggable.
    throw new Error(`S3 PUT ${res.status}: ${(res.body || "").slice(0, 300)}`);
  }
  return key;
}
