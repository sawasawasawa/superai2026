// Copy this file to config.js (which is gitignored) and paste your TEMP hackathon creds.
// Region is us-west-2. These session creds expire in a few hours - fine for a demo.
// NEVER commit real creds: the hackathon repo is public.

// Backend HTTP API base URL (HttpApiUrl stack output).
window.BUAYA_API = "https://xxxx.execute-api.us-west-2.amazonaws.com";

// WebSocket API base URL (WsApiUrl stack output), used by the live copilot panel.
// Format: wss://<wsApiId>.execute-api.us-west-2.amazonaws.com/prod
// Leave empty to run the product app with the live panel in flagged-stub mode.
window.BUAYA_WS = "";

// S3 recordings bucket (RecordingsBucket stack output). Empty = no audio upload / no async pass.
window.BUAYA_BUCKET = "";

window.BUAYA_CREDS = {
  accessKeyId: "ASIA...",
  secretAccessKey: "...",
  sessionToken: "...",
};
