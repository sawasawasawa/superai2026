const { TranscribeClient, StartTranscriptionJobCommand } = require('@aws-sdk/client-transcribe');

const transcribe = new TranscribeClient({});

// Map file extensions to Transcribe MediaFormat values.
const FMT = {
  m4a: 'mp4', aac: 'mp4', mov: 'mp4', mp4: 'mp4',
  mp3: 'mp3', wav: 'wav', flac: 'flac',
  ogg: 'ogg', oga: 'ogg', amr: 'amr', webm: 'webm',
};

/**
 * S3 ObjectCreated (prefix audio/) -> start a Transcribe batch job.
 * Output JSON lands in transcripts/<jobName>.json in the same bucket.
 * IdentifyLanguage handles the English / Mandarin / Malay code-switching common in SG.
 */
exports.handler = async (event) => {
  for (const rec of event.Records || []) {
    const bucket = rec.s3.bucket.name;
    const key = decodeURIComponent(rec.s3.object.key.replace(/\+/g, ' '));
    const ext = (key.split('.').pop() || '').toLowerCase();
    const base = key.replace(/^audio\//, '').replace(/\.[^.]+$/, '');
    const jobName = `buaya-${base}-${Date.now()}`.replace(/[^0-9A-Za-z._-]/g, '-');

    await transcribe.send(
      new StartTranscriptionJobCommand({
        TranscriptionJobName: jobName,
        IdentifyLanguage: true,
        LanguageOptions: ['en-US', 'en-IN', 'zh-CN', 'ms-MY'],
        MediaFormat: FMT[ext] || 'mp4',
        Media: { MediaFileUri: `s3://${bucket}/${key}` },
        OutputBucketName: bucket,
        OutputKey: `transcripts/${jobName}.json`,
      }),
    );
    console.log('started transcription job', jobName, 'for', key);
  }
  return { ok: true };
};
