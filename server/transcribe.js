// Team radio transcription. Every clip is turned into text on this laptop with
// OpenAI's Whisper speech model, run locally through Transformers.js: free, no
// account, nothing leaves the laptop, and it keeps working offline once the model
// has been downloaded (first use only, into cache/models/).
//
// Clips are transcribed once, newest first, and saved in cache/transcripts.json.
// Each result has the text plus timed chunks, so screens can show the words as
// they are spoken.
//
// The model itself runs in its own process (transcribe-worker.js) at a lower priority:
// a clip keeps the CPU busy for seconds, and in the server's own process that froze the
// live timing for 10-40 s at a time (Abu Dhabi 2026: 16 freezes during the race).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fork } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';

const WORKER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'transcribe-worker.js');
const CLIP_TIMEOUT_MS = 3 * 60000; // a clip that takes longer than this: restart the model

// Things Whisper "hears" in engine noise or silence; not speech.
const NOT_SPEECH = /^\s*([[(][^\])]*[\])]|thank you\.?|thanks for watching!?|you|\.+|bye\.?)\s*$/i;

function clean(text) {
  const t = String(text || '').replace(/\s*[[(](?:music|engine|noise|static|silence|blank_audio|inaudible|beep|radio)[^\])]*[\])]\s*/gi, ' ').replace(/\s+/g, ' ').trim();
  return NOT_SPEECH.test(t) ? '' : t;
}

export class Transcriber extends EventEmitter {
  /**
   * getClip(path) -> Promise<Buffer> of the mp3 (shared with the radio proxy and its cache).
   * model: a Whisper model on Hugging Face in ONNX form.
   */
  constructor({ cacheDir, getClip, model = 'onnx-community/whisper-small.en', dtype = 'q8', enabled = true, log = console }) {
    super();
    this.cacheDir = cacheDir;
    this.getClip = getClip;
    this.model = model;
    this.dtype = dtype;
    this.log = log;
    this.file = path.join(cacheDir, 'transcripts.json');
    this.done = {};
    try { this.done = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { /* none yet */ }
    // Clips over 30 s used to be cut off there: do those again (in full) when they're next needed.
    for (const [k, v] of Object.entries(this.done)) if (v?.secs > 30 && !v.whole) delete this.done[k];
    this.queue = [];
    this.busy = false;
    this.state = enabled ? 'idle' : 'off'; // idle | loading | ready | working | unavailable | off
    this.detail = '';
  }

  status() {
    return { state: this.state, detail: this.detail, queued: this.queue.length, model: this.model };
  }

  /** Saved transcripts whose clip path starts with `prefix` (one session's). */
  forSession(prefix) {
    const out = {};
    for (const [k, v] of Object.entries(this.done)) if (!prefix || k.startsWith(prefix)) out[k] = v;
    return out;
  }

  /** Queue a clip. urgent = a new live clip: goes before any backlog. */
  add(clipPath, { urgent = false } = {}) {
    if (this.state === 'off' || this.state === 'unavailable' || !clipPath) return;
    if (this.done[clipPath] || this.queue.includes(clipPath) || this.current === clipPath) return;
    if (urgent) this.queue.unshift(clipPath); else this.queue.push(clipPath);
    this.#pump();
  }

  /** Start the model's process and load the model (once; again after it was unloaded or stopped). */
  async #load() {
    if (this.proc) return this.proc;
    this.state = 'loading';
    this.detail = fs.existsSync(path.join(this.cacheDir, 'models')) ? 'Loading the speech model' : 'Downloading the speech model (first time only)';
    this.emit('status', this.status());
    const w = fork(WORKER, [], { serialization: 'advanced', stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    // Below the server, so the live timing and the screens always come first.
    try { os.setPriority(w.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* not allowed: fine */ }
    const proc = { w, pending: new Map(), seq: 0 }; // pending: clip id -> { ok, fail, timer }
    let readyWait = null;
    const gone = (why) => {
      if (this.proc === proc) this.proc = null;
      for (const p of proc.pending.values()) { clearTimeout(p.timer); p.fail(new Error(why)); }
      proc.pending.clear();
      readyWait?.fail(new Error(why));
    };
    w.on('exit', (code) => gone(`the speech model stopped (exit code ${code})`));
    w.on('error', (e) => gone(`the speech model: ${e.message}`));
    w.on('message', (m) => {
      if (m?.type === 'ready') readyWait?.ok(m);
      else if (m?.type === 'failed') { if (m.missing) readyWait?.ok(m); else readyWait?.fail(new Error(m.error)); }
      else if (m?.type === 'result' || m?.type === 'error') {
        const p = proc.pending.get(m.id);
        if (!p) return;
        proc.pending.delete(m.id);
        clearTimeout(p.timer);
        if (m.type === 'result') p.ok(m); else p.fail(new Error(m.error));
      }
    });
    let ready;
    try {
      ready = await new Promise((ok, fail) => {
        readyWait = { ok, fail };
        w.send({ type: 'load', model: this.model, dtype: this.dtype, modelsDir: path.join(this.cacheDir, 'models') });
      });
    } catch (e) {
      w.kill();
      throw e;
    } finally {
      readyWait = null;
    }
    if (ready.type === 'failed') { // the packages aren't installed
      w.kill();
      this.state = 'unavailable';
      this.detail = 'Speech model not installed: run "npm install" in the Pit Wall folder';
      this.queue = [];
      this.log.warn?.(`[radio] transcription unavailable: ${this.detail}`);
      this.emit('status', this.status());
      return null;
    }
    this.proc = proc;
    this.log.log?.(`[radio] speech model ready (${this.model}, ${Math.round(ready.ms / 1000)}s, in its own process)`);
    this.state = 'ready';
    this.detail = '';
    this.emit('status', this.status());
    return proc;
  }

  /** One clip through the model's process: { text, chunks, secs, took }. */
  #run(proc, mp3) {
    const id = ++proc.seq;
    return new Promise((ok, fail) => {
      const timer = setTimeout(() => {
        // Stuck: stop that process (failing this clip); the next clip starts a fresh one.
        proc.pending.delete(id);
        fail(new Error(`no answer in ${CLIP_TIMEOUT_MS / 60000} minutes; restarting the speech model`));
        if (this.proc === proc) this.proc = null;
        proc.w.kill();
      }, CLIP_TIMEOUT_MS);
      proc.pending.set(id, { ok, fail, timer });
      proc.w.send({ type: 'clip', id, mp3 });
    });
  }

  async #pump() {
    if (this.busy) return;
    this.busy = true;
    clearTimeout(this.idleTimer);
    try {
      while (this.queue.length) {
        const proc = await this.#load().catch((e) => {
          this.state = 'unavailable';
          this.detail = `Speech model failed to load: ${e.message}`;
          this.log.warn?.(`[radio] ${this.detail}`);
          this.emit('status', this.status());
          return null;
        });
        if (!proc) { this.queue = []; break; }
        const clip = this.current = this.queue.shift();
        this.state = 'working';
        try {
          const r = await this.#run(proc, await this.getClip(clip));
          const entry = {
            text: clean(r.text),
            chunks: (r.chunks || []).map((c) => ({ t: c.t, text: clean(c.text) })).filter((c) => c.text),
            secs: r.secs,
            took: r.took,
            whole: true, // read in 30 s pieces when longer (see transcribe-worker.js)
            model: this.model.split('/').pop(),
          };
          this.done[clip] = entry;
          this.#save();
          this.emit('text', clip, entry);
        } catch (e) {
          this.log.warn?.(`[radio] could not transcribe ${clip.split('/').pop()}: ${e.message}`);
        }
        this.current = null;
      }
    } finally {
      this.busy = false;
      if (this.state === 'working') this.state = this.proc ? 'ready' : 'idle';
      this.emit('status', this.status());
      // Free the memory (~1 GB) when nothing has come in for a while; it reloads in seconds.
      this.idleTimer = setTimeout(() => this.#unload(), 20 * 60000);
    }
  }

  #unload() {
    if (this.busy || !this.proc) return;
    this.proc.w.kill();
    this.proc = null;
    this.state = 'idle';
    this.emit('status', this.status());
  }

  #save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      try {
        fs.mkdirSync(this.cacheDir, { recursive: true });
        fs.writeFileSync(this.file, JSON.stringify(this.done));
      } catch (e) { this.log.warn?.(`[radio] could not save transcripts: ${e.message}`); }
    }, 1000);
  }
}
