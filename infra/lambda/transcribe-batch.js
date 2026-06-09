const { TranscribeClient, StartTranscriptionJobCommand } = require('@aws-sdk/client-transcribe');

const tx = new TranscribeClient({});

// S3 ObjectCreated on recordings/{userId}/{sessionTs}.wav -> start an Amazon Transcribe BATCH job.
// Batch is more accurate than the live stream and gives us speaker labels. The output JSON is
// written to a deterministic key (transcripts/{userId}/{sessionTs}.json) so AnalyzeFn can map the
// result straight back to the original BuayaEvents row. sessionTs is the join key end to end.
exports.handler = async (event) => {
  for (const rec of event.Records || []) {
    const bucket = rec.s3.bucket.name;
    const key = decodeURIComponent(String(rec.s3.object.key).replace(/\+/g, ' '));
    const m = key.match(/^recordings\/(.+)\/(\d+)\.wav$/);
    if (!m) { console.warn('skip unrecognized key', key); continue; }
    const userId = m[1];
    const sessionTs = m[2];
    const safeUser = userId.replace(/[^0-9a-zA-Z._-]/g, '_');
    const jobName = `buaya-${safeUser}-${sessionTs}-${Date.now()}`; // unique per upload
    const outputKey = `transcripts/${userId}/${sessionTs}.json`;
    try {
      await tx.send(new StartTranscriptionJobCommand({
        TranscriptionJobName: jobName,
        LanguageCode: 'en-US', // match the live stream; swap to en-IN / en-AU for SG accents
        MediaFormat: 'wav',
        Media: { MediaFileUri: `s3://${bucket}/${key}` },
        OutputBucketName: bucket,
        OutputKey: outputKey,
        Settings: { ShowSpeakerLabels: true, MaxSpeakerLabels: 4 },
      }));
      console.log('started transcription', jobName, '->', outputKey);
    } catch (e) {
      console.error('StartTranscriptionJob failed', jobName, e && e.name, e && e.message);
    }
  }
  return { ok: true };
};
