// The speech model's own process (started by transcribe.js). Decoding an mp3 and running
// Whisper keep the CPU busy for seconds per clip; in the server's process that froze
// everything else (the live feed, every screen) for up to 40 s at a time. Here it runs on
// its own, at a lower priority than the server.
//
// Messages in:  { type: 'load', model, dtype, modelsDir }
//               { type: 'clip', id, mp3 }              (mp3: the clip's bytes)
// Messages out: { type: 'ready', ms } | { type: 'failed', error, missing }
//               { type: 'result', id, text, chunks, secs, took } | { type: 'error', id, error }

import { timestampLogs } from './logtime.js';

timestampLogs(); // its output goes to the same log as the server's

let asr = null;
let MPEGDecoder = null;
// Whisper hears 30 s at a time: anything longer is cut there unless it's read in
// overlapping pieces (Abu Dhabi 2026: two clips over 30 s, both cut off).
const WINDOW_S = 30;

/** MP3 bytes -> 16 kHz mono samples, which is what Whisper wants. A fresh decoder per clip
 * (re-using one with reset() makes mpg123 error out and eat memory). */
async function toPcm16k(buf) {
  const decoder = new MPEGDecoder();
  await decoder.ready;
  let r;
  try { r = decoder.decode(new Uint8Array(buf)); } finally { decoder.free(); }
  if (!r.samplesDecoded) throw new Error('could not decode the clip');
  const L = r.channelData[0], R = r.channelData[1] || L;
  const ratio = r.sampleRate / 16000;
  const out = new Float32Array(Math.floor(L.length / ratio));
  for (let i = 0; i < out.length; i++) { // average each 16 kHz step's samples: a simple low-pass + resample
    const a = Math.floor(i * ratio), b = Math.max(a + 1, Math.floor((i + 1) * ratio));
    let s = 0;
    for (let k = a; k < b; k++) s += (L[k] + R[k]) / 2;
    out[i] = s / (b - a);
  }
  return out;
}

async function load({ model, dtype, modelsDir }) {
  let tf, mpg;
  try {
    tf = await import('@huggingface/transformers');
    mpg = await import('mpg123-decoder');
  } catch (e) {
    return process.send({ type: 'failed', error: e.message, missing: true });
  }
  try {
    tf.env.cacheDir = modelsDir;
    MPEGDecoder = mpg.MPEGDecoder;
    const t = Date.now();
    asr = await tf.pipeline('automatic-speech-recognition', model, { dtype, device: 'cpu' });
    process.send({ type: 'ready', ms: Date.now() - t });
  } catch (e) {
    process.send({ type: 'failed', error: e.message, missing: false });
  }
}

async function clip({ id, mp3 }) {
  try {
    const audio = await toPcm16k(mp3);
    const t = Date.now();
    const long = audio.length > WINDOW_S * 16000;
    const r = await asr(audio, { return_timestamps: true, ...(long ? { chunk_length_s: WINDOW_S, stride_length_s: 5 } : {}) });
    process.send({ type: 'result', id, text: r.text || '', chunks: (r.chunks || []).map((c) => ({ t: c.timestamp, text: c.text })), secs: +(audio.length / 16000).toFixed(1), took: Date.now() - t });
  } catch (e) {
    process.send({ type: 'error', id, error: e.message });
  }
}

// One message at a time, in order (the server only sends the next clip after a result anyway).
let chain = Promise.resolve();
process.on('message', (m) => {
  chain = chain.then(() => (m?.type === 'load' ? load(m) : m?.type === 'clip' ? clip(m) : null));
});
// The server has gone (closed, crashed): don't linger holding a gigabyte of model.
process.on('disconnect', () => process.exit(0));
