// Audio + AWS constants. These MUST match the backend so the async batch pass works:
//  - transcribe-batch.js sets MediaFormat: 'wav' and matches key ^recordings/(.+)/(\d+)\.wav$
//  - the Recordings bucket fires ObjectCreated only for prefix 'recordings/' + suffix '.wav'
//  - 16 kHz mono 16-bit PCM mirrors exactly what the web client (web/src/main.js) uploads.
export const REGION = "us-west-2";
export const SAMPLE_RATE = 16000; // Hz
export const CHANNELS = 1; // mono
export const BITS_PER_SAMPLE = 16;
export const S3_SERVICE = "s3";
