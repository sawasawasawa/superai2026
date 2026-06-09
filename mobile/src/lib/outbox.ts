// Durable upload outbox: mirrors the web client's "never lose a recording" guarantee.
// Each finished recording is queued (with its own file on disk). flush() retries the head
// of the queue until S3 accepts it, then drops it. Survives app restarts and offline periods.
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system";
import { uploadWav } from "./s3";

const KEY = "buaya_upload_outbox";

export type OutboxItem = {
  fileUri: string;
  userId: string;
  sessionTs: number;
};

async function load(): Promise<OutboxItem[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(KEY)) || "[]");
  } catch {
    return [];
  }
}

async function save(q: OutboxItem[]): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(q));
  } catch {
    // best-effort; the file is still on disk and will be retried next launch
  }
}

export async function enqueue(item: OutboxItem): Promise<void> {
  const q = await load();
  q.push(item);
  await save(q);
}

export async function pendingCount(): Promise<number> {
  return (await load()).length;
}

let flushing = false;

// Drain the queue head-first. Stops on the first failure (keeps the rest queued) so we
// preserve order and don't hammer a dead network. Returns the number still pending.
export async function flush(onChange?: (pending: number) => void): Promise<number> {
  if (flushing) return (await load()).length;
  flushing = true;
  try {
    let q = await load();
    while (q.length) {
      const item = q[0];
      try {
        await uploadWav(item.fileUri, item.userId, item.sessionTs);
        q.shift();
        await save(q);
        // clean up the local copy now that it's safely in S3
        try {
          await FileSystem.deleteAsync(item.fileUri, { idempotent: true });
        } catch {}
        onChange?.(q.length);
      } catch (e) {
        break; // leave it (and the rest) queued; caller retries later
      }
    }
    return q.length;
  } finally {
    flushing = false;
  }
}
