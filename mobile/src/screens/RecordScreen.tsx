import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  PermissionsAndroid,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useAuth } from "../auth/AuthContext";
import { initRecorder, startRecording, stopRecording } from "../lib/recording";
import { enqueue, flush, pendingCount } from "../lib/outbox";

function fmt(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function RecordScreen() {
  const { userId, logout } = useAuth();
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [status, setStatus] = useState("Ready");
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState(0);

  const sessionTs = useRef(0);
  const startedAt = useRef(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const refreshPending = useCallback(async () => {
    setPending(await pendingCount());
  }, []);

  // On mount: prime the native recorder and drain any uploads left from a previous run.
  // We deliberately do NOT keep the screen awake: the OS background-audio mode keeps the
  // recording going with the display off, which is the whole energy point vs the browser.
  useEffect(() => {
    initRecorder();
    refreshPending();
    flush(setPending).catch(() => {});

    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") flush(setPending).catch(() => {});
    });
    return () => {
      sub.remove();
      if (timer.current) clearInterval(timer.current);
    };
  }, [refreshPending]);

  async function ensureMicPermission(): Promise<boolean> {
    if (Platform.OS !== "android") return true; // iOS prompts via Info.plist on first use
    try {
      const granted = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
        {
          title: "Microphone access",
          message: "BUAYA needs the microphone to record.",
          buttonPositive: "OK",
        }
      );
      return granted === PermissionsAndroid.RESULTS.GRANTED;
    } catch {
      return false;
    }
  }

  function startTimer() {
    startedAt.current = Date.now();
    setElapsed(0);
    timer.current = setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt.current) / 1000));
    }, 1000);
  }
  function stopTimer() {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  }

  async function onRecord() {
    const ok = await ensureMicPermission();
    if (!ok) {
      Alert.alert(
        "Microphone blocked",
        "Enable microphone access for BUAYA in Settings, then try again."
      );
      return;
    }
    sessionTs.current = Date.now(); // epoch ms => the S3 key + backend join key
    startRecording();
    setRecording(true);
    setStatus("Recording");
    startTimer();
  }

  async function onStop() {
    setRecording(false);
    stopTimer();
    setStatus("Uploading");
    setUploading(true);
    try {
      const uri = await stopRecording(sessionTs.current);
      if (uri) {
        await enqueue({ fileUri: uri, userId: userId as string, sessionTs: sessionTs.current });
        const left = await flush(setPending);
        setStatus(left > 0 ? `${left} queued (will retry)` : "Uploaded");
      } else {
        setStatus("Nothing recorded");
      }
    } catch (e: any) {
      // The recording is safely queued on disk; it retries on next open / foreground.
      setStatus(`Saved, upload deferred: ${e?.message ?? "network error"}`);
      await refreshPending();
    } finally {
      setUploading(false);
    }
  }

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.who}>recording as: {userId}</Text>
        <Pressable onPress={logout} hitSlop={10}>
          <Text style={styles.signout}>Sign out</Text>
        </Pressable>
      </View>

      <View style={styles.center}>
        <Pressable
          onPress={recording ? onStop : onRecord}
          disabled={uploading && !recording}
          style={({ pressed }) => [
            styles.recBtn,
            recording ? styles.recBtnLive : styles.recBtnIdle,
            pressed && styles.recBtnPressed,
          ]}
        >
          {recording ? (
            <View style={styles.stopSquare} />
          ) : (
            <Text style={styles.recLabel}>Record</Text>
          )}
        </Pressable>

        <Text style={styles.timer}>{fmt(elapsed)}</Text>

        <View style={styles.statusRow}>
          {uploading ? <ActivityIndicator color="#9a9aa0" /> : null}
          <Text style={styles.status}>
            {recording ? "● " : ""}
            {status}
          </Text>
        </View>

        {pending > 0 && !uploading ? (
          <Text style={styles.pending}>{pending} queued (will retry)</Text>
        ) : null}
      </View>

      <Text style={styles.footnote}>
        Records locally and uploads on stop. No live stream, screen can stay off.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0b0b0c", paddingHorizontal: 20 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: 8,
  },
  who: { color: "#9a9aa0", fontSize: 14 },
  signout: { color: "#e5484d", fontSize: 14, fontWeight: "600" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 24 },
  recBtn: {
    width: 168,
    height: 168,
    borderRadius: 84,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 4,
  },
  recBtnIdle: { backgroundColor: "#e5484d", borderColor: "#7a1f22" },
  recBtnLive: { backgroundColor: "#161618", borderColor: "#e5484d" },
  recBtnPressed: { opacity: 0.85 },
  recLabel: { color: "#fff", fontSize: 22, fontWeight: "800" },
  stopSquare: { width: 56, height: 56, borderRadius: 8, backgroundColor: "#e5484d" },
  timer: {
    color: "#fff",
    fontSize: 52,
    fontWeight: "200",
    fontVariant: ["tabular-nums"],
  },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  status: { color: "#cfcfd4", fontSize: 16 },
  pending: { color: "#d99a2b", fontSize: 14 },
  footnote: {
    color: "#5b5b61",
    fontSize: 12,
    textAlign: "center",
    paddingBottom: 18,
  },
});
