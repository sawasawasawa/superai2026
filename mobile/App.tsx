// Relevnt mobile: the lean pocket recorder.
//
// The whole point of the native app (see docs/LEAN.md): no audio leaves the device while you
// talk. Live captions run on-device (SFSpeechRecognizer / Android SpeechRecognizer via
// expo-speech-recognition) and are strictly best-effort cosmetics; the recording itself is
// compressed m4a (~0.5MB/min) uploaded ONCE on stop through a presigned URL (POST /upload-url),
// where the existing pipeline takes over: S3 -> transcribe-batch (Groq Whisper or Amazon
// Transcribe) -> analyze -> the shared knowledgebase. One short radio burst per conversation,
// near-zero cost, no AWS credentials on the device.

import Constants from 'expo-constants';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Audio } from 'expo-av';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';

const API: string = Constants.expoConfig?.extra?.apiUrl || '';
const USER_ID: string = Constants.expoConfig?.extra?.defaultUserId || 'buaya';

type Phase = 'idle' | 'recording' | 'saving' | 'done' | 'error';

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export default function App() {
  const [phase, setPhase] = useState<Phase>('idle');
  const [seconds, setSeconds] = useState(0);
  const [captions, setCaptions] = useState('');
  const [error, setError] = useState('');
  const recordingRef = useRef<Audio.Recording | null>(null);
  const tsRef = useRef(0);
  const finalsRef = useRef('');
  const clockRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // On-device captions (best-effort; recording never depends on them).
  useSpeechRecognitionEvent('result', (e) => {
    const txt = e.results?.[0]?.transcript || '';
    if (!txt) return;
    if (e.isFinal) finalsRef.current = `${finalsRef.current} ${txt}`.trim();
    setCaptions(e.isFinal ? finalsRef.current : `${finalsRef.current} ${txt}`.trim());
  });
  useSpeechRecognitionEvent('error', (e) => console.warn('speech recognition error (captions off)', e.error));

  useEffect(() => () => { if (clockRef.current) clearInterval(clockRef.current); }, []);

  async function start() {
    setError('');
    try {
      const mic = await Audio.requestPermissionsAsync();
      if (!mic.granted) throw new Error('microphone permission denied');
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
        staysActiveInBackground: true, // pocket recording: keep capturing with the screen off
      });
      const { recording } = await Audio.Recording.createAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      recordingRef.current = recording;
      tsRef.current = Date.now();
      finalsRef.current = '';
      setCaptions('');
      setSeconds(0);
      clockRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
      setPhase('recording');

      // Captions: ask, then start; any failure is a silent no-op (cosmetic feature).
      try {
        const sr = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
        if (sr.granted) {
          ExpoSpeechRecognitionModule.start({ lang: 'en-US', interimResults: true, continuous: true });
        }
      } catch (e) { console.warn('captions unavailable', e); }
    } catch (e: any) {
      setError(String(e?.message || e));
      setPhase('error');
    }
  }

  async function stop() {
    if (clockRef.current) { clearInterval(clockRef.current); clockRef.current = null; }
    try { ExpoSpeechRecognitionModule.stop(); } catch {}
    setPhase('saving');
    try {
      const rec = recordingRef.current;
      if (!rec) throw new Error('no active recording');
      await rec.stopAndUnloadAsync();
      const uri = rec.getURI();
      recordingRef.current = null;
      if (!uri) throw new Error('recording produced no file');
      const ts = tsRef.current;
      const durationMs = seconds * 1000;

      // 1) Create the knowledgebase row immediately (same contract as the web recorder).
      await fetch(`${API}/events`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: USER_ID, ts, type: 'transcript', text: finalsRef.current || '(transcribing...)', durationMs }),
      });

      // 2) One radio burst: presigned PUT of the compressed m4a; the pipeline does the rest.
      const presign = await fetch(`${API}/upload-url`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: USER_ID, ts, ext: 'm4a' }),
      });
      if (!presign.ok) throw new Error(`upload-url HTTP ${presign.status}`);
      const { url, contentType } = await presign.json();
      const blob = await (await fetch(uri)).blob();
      const put = await fetch(url, { method: 'PUT', headers: { 'content-type': contentType }, body: blob });
      if (!put.ok) throw new Error(`S3 PUT HTTP ${put.status}`);

      setPhase('done');
    } catch (e: any) {
      setError(String(e?.message || e));
      setPhase('error');
    }
  }

  const recording = phase === 'recording';
  return (
    <SafeAreaView style={st.root}>
      <StatusBar style="dark" />
      <Text style={st.brand}>relevnt</Text>
      <Text style={st.hint}>
        {phase === 'idle' && 'Tap to record. Captions stay on this device; one upload on stop.'}
        {recording && fmt(seconds)}
        {phase === 'saving' && 'Saving to the knowledgebase...'}
        {phase === 'done' && 'Saved. Transcribing and analyzing in the background.'}
        {phase === 'error' && (error || 'Something went wrong.')}
      </Text>

      <View style={st.center}>
        {phase === 'saving' ? (
          <ActivityIndicator size="large" color="#5b21b6" />
        ) : (
          <Pressable
            onPress={recording ? stop : start}
            style={({ pressed }) => [st.rec, recording && st.recOn, pressed && { transform: [{ scale: 0.97 }] }]}
          >
            <View style={recording ? st.stopIcon : st.dotIcon} />
          </Pressable>
        )}
        <Text style={st.recLabel}>{recording ? 'Stop and save' : phase === 'done' ? 'Record another' : 'Record'}</Text>
      </View>

      <ScrollView style={st.captions} contentContainerStyle={{ padding: 16 }}>
        <Text style={st.captionText}>{captions || (recording ? 'listening...' : '')}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#faf9f7' },
  brand: { fontSize: 22, fontWeight: '700', color: '#5b21b6', textAlign: 'center', marginTop: 18, letterSpacing: 0.5 },
  hint: { textAlign: 'center', color: '#6b7280', marginTop: 6, paddingHorizontal: 24, minHeight: 20 },
  center: { alignItems: 'center', marginTop: 36 },
  rec: {
    width: 112, height: 112, borderRadius: 999, backgroundColor: '#d1102f',
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#b00020', shadowOpacity: 0.45, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, elevation: 10,
  },
  recOn: { backgroundColor: '#9c0822' },
  dotIcon: { width: 34, height: 34, borderRadius: 999, backgroundColor: '#fff' },
  stopIcon: { width: 30, height: 30, borderRadius: 6, backgroundColor: '#fff' },
  recLabel: { marginTop: 14, color: '#111827', fontWeight: '600' },
  captions: { flex: 1, marginTop: 28, marginHorizontal: 16, marginBottom: 16, backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#e5e7eb' },
  captionText: { color: '#111827', fontSize: 16, lineHeight: 24 },
});
