// Thin wrapper around react-native-audio-record. It records 16 kHz mono 16-bit PCM and
// writes a proper RIFF/WAVE file (stop() resolves to its path). That is byte-for-byte the
// format the BUAYA backend expects (MediaFormat 'wav'), so the async batch transcription +
// courtroom analysis pipeline upgrades the row in place with zero backend changes.
//
// Crucially: NO live streaming. We do not open an Amazon Transcribe stream or any websocket
// while recording. We just capture to a local file and upload once on stop. That is the
// whole energy story vs the browser (no continuous network, no per-frame encode, screen off).
import AudioRecord from "react-native-audio-record";
import * as FileSystem from "expo-file-system";
import { SAMPLE_RATE, CHANNELS, BITS_PER_SAMPLE } from "../constants";

let initialised = false;
let recording = false;

// react-native-audio-record always writes to this same filename, overwriting each run.
// We therefore COPY it to a unique per-session path on stop (so a queued upload is never
// clobbered by the next recording).
const SCRATCH_WAV = "buaya_scratch.wav";

export function initRecorder(): void {
  if (initialised) return;
  AudioRecord.init({
    sampleRate: SAMPLE_RATE,
    channels: CHANNELS,
    bitsPerSample: BITS_PER_SAMPLE,
    // Android AudioSource. 6 = VOICE_RECOGNITION: unprocessed-ish, good for transcription
    // and avoids aggressive call-style AGC. Ignored on iOS.
    audioSource: 6,
    wavFile: SCRATCH_WAV,
  });
  initialised = true;
}

export function isRecording(): boolean {
  return recording;
}

export function startRecording(): void {
  if (recording) return;
  initRecorder();
  AudioRecord.start();
  recording = true;
}

// Stop, then copy the scratch wav to a stable per-session file. Returns the file:// uri of
// the copy (the thing we upload / queue), or "" if nothing was captured.
export async function stopRecording(sessionTs: number): Promise<string> {
  if (!recording) return "";
  recording = false;

  let srcPath = await AudioRecord.stop(); // absolute path or file:// uri
  if (!srcPath) return "";
  const srcUri = srcPath.startsWith("file://") ? srcPath : "file://" + srcPath;

  const destUri = `${FileSystem.documentDirectory}buaya_${sessionTs}.wav`;
  try {
    await FileSystem.copyAsync({ from: srcUri, to: destUri });
  } catch (e) {
    // If the copy fails, fall back to uploading the scratch file directly.
    return srcUri;
  }
  return destUri;
}
