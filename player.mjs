// RTTTL parser and Web Audio transport. Importing this module never opens an audio device.
const semitones = {
  c_: -10, c: -9, 'c#': -8, d_: -8, d: -7, 'd#': -6, e_: -6, e: -5,
  f_: -5, f: -4, 'f#': -3, g_: -3, g: -2, 'g#': -1, a_: -1, a: 0,
  'a#': 1, b_: 1, b: 2,
};

// Match Python's nearest-even rounding, e.g. a 62.5 ms note is 62 ms.
function round(value) {
  const lower = Math.floor(value);
  return value - lower === 0.5 && lower % 2 === 0 ? lower : Math.round(value);
}

function cleanLabel(value) {
  return value.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, '').trim();
}

export function parseTune(text, source = '') {
  if (typeof text !== 'string' || text.length > 65536 ||
      typeof source !== 'string' || source.length > 4096) return null;
  const input = text.replace(/\0/g, '');
  const sequence = /([^:\r\n]{1,96}):([^:\r\n]*):([^\r\n]+)/;
  const match = sequence.exec(input) || sequence.exec(input.replace(/:\s+/g, ':'));
  if (!match) return null;
  const [, rawTitle, settings, notes] = match;
  const defaults = {d: 4, o: 6, b: 63};
  for (const field of settings.split(',')) {
    if (!field.trim()) continue;
    const parsed = /^([dob])\s*=\s*\+?(\d+)$/i.exec(field.trim());
    if (!parsed) return null;
    defaults[parsed[1].toLowerCase()] = Number(parsed[2]);
  }
  const {d, o, b: bpm} = defaults;
  if (!Number.isSafeInteger(d) || d < 1 || o > 10 || !Number.isSafeInteger(bpm) || bpm < 1) return null;

  const tones = [];
  let durationMs = 0;
  for (const item of notes.split(',')) {
    const token = item.trim();
    if (!token) continue;
    const parsed = /^(\d*)([a-gp])([#_]?)(\.?)(\d*)$/i.exec(token);
    if (!parsed || tones.length >= 4096) return null;
    const [, duration, name, accidental, dotted, register] = parsed;
    const divisor = Number(duration || d);
    const octave = Number(register || o);
    const note = name.toLowerCase() + accidental;
    if (!Number.isSafeInteger(divisor) || !divisor || octave > 10 || (note !== 'p' && !(note in semitones))) return null;
    const frequency = note === 'p' ? 0 : round(440 * 2 ** ((semitones[note] + 12 * (octave - 4)) / 12));
    const ms = round(240000 / bpm / divisor * (dotted ? 1.5 : 1));
    durationMs += ms;
    if (durationMs > 3600000) return null;
    tones.push({token, frequency, durationMs: ms});
  }
  // Keep sub-millisecond tokens for indexing, but require some playable time.
  if (!durationMs) return null;

  source = cleanLabel(source).replaceAll('\\', '/');
  const path = source.split('/').filter(Boolean);
  const category = path.length > 1 ? path[0] : 'library';
  const fallback = path.at(-1)?.replace(/\.[^.]*$/, '') || 'Untitled';
  const title = (cleanLabel(rawTitle.replace(/\s+/g, ' ')) || fallback).replaceAll('_', ' ');
  return {title, source, category, bpm, tones, durationMs};
}

const clamp = (number, min, max) => Math.max(min, Math.min(max, Number(number) || 0));
const amplitude = volume => 0.15 * volume / 100;
const fade = 0.003;

// The audio clock drives playback. The UI timer only reads progress, so browser
// rendering delays never change note timing or sustain the final note.
export class Beeper {
  constructor(onTick = () => {}, onEnd = () => {}) {
    this.onTick = onTick;
    this.onEnd = onEnd;
    this._drive = 90;
    this._volume = 35;
  }

  get drive() { return this._drive; }
  set drive(value) {
    this._drive = clamp(value, 5, 100);
    const session = this.session;
    if (!session?.oscillator) return;
    // Leave the sounding note alone. Only replace future amplitude envelopes.
    const next = session.starts.findIndex(time => time > this.context.currentTime);
    if (next >= 0) this.scheduleEnvelope(session, next);
  }

  get volume() { return this._volume; }
  set volume(value) {
    this._volume = clamp(value, 0, 100);
    this.session?.output?.gain.setTargetAtTime(amplitude(this.volume), this.context.currentTime, fade);
  }

  scheduleEnvelope(session, first) {
    const {starts, envelope, tune} = session;
    const gain = envelope.gain;
    const start = Math.max(session.begin, starts[first]);
    gain.cancelScheduledValues(start);
    gain.setValueAtTime(0, start);
    for (let i = first; i < starts.length; ++i) {
      const tone = tune.tones[i];
      if (!tone.frequency || !tone.durationMs) continue;
      const at = Math.max(starts[i], session.begin);
      const off = starts[i] + Math.max(1, round(tone.durationMs * this.drive / 100)) / 1000;
      if (off <= at) continue; // A seek may land in the silent part of a note.
      const ramp = Math.min(fade, (off - at) / 2);
      gain.setValueAtTime(0, at);
      gain.linearRampToValueAtTime(1, at + ramp);
      gain.setValueAtTime(1, off - ramp);
      gain.linearRampToValueAtTime(0, off);
    }
  }

  async play(tune, offsetMs = 0) {
    this.stop();
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Context) throw new Error('Web Audio is unavailable in this browser.');
    if (!this.context || this.context.state === 'closed') this.context = new Context();
    const ctx = this.context;
    const offset = clamp(offsetMs, 0, tune.durationMs);
    const session = this.session = {tune, offset};
    try {
      // Resume synchronously from the initiating gesture, including on mobile Safari.
      if (ctx.state !== 'running') await ctx.resume();
      if (this.session !== session) return;
      if (offset === tune.durationMs) {
        this.session = null;
        this.onEnd();
        return;
      }
      const oscillator = session.oscillator = ctx.createOscillator();
      const envelope = session.envelope = ctx.createGain();
      const output = session.output = ctx.createGain();
      oscillator.type = 'square';
      envelope.gain.value = 0;
      output.gain.value = amplitude(this.volume);
      oscillator.connect(envelope);
      envelope.connect(output);
      output.connect(ctx.destination);

      session.begin = ctx.currentTime + 0.012;
      session.origin = session.begin - offset / 1000;
      let ms = 0;
      session.starts = tune.tones.map(tone => {
        const start = session.origin + ms / 1000;
        ms += tone.durationMs;
        return start;
      });
      session.index = Math.max(0, session.starts.findLastIndex(time => time <= session.begin));
      for (let i = session.index; i < tune.tones.length; ++i) {
        const {frequency, durationMs} = tune.tones[i];
        if (frequency && durationMs) oscillator.frequency.setValueAtTime(frequency, Math.max(session.begin, session.starts[i]));
      }
      this.scheduleEnvelope(session, session.index);
      oscillator.onended = () => {
        oscillator.disconnect();
        envelope.disconnect();
        output.disconnect();
        if (this.session !== session) return;
        clearInterval(session.timer);
        this.session = null;
        this.onEnd();
      };
      oscillator.start(session.begin);
      oscillator.stop(session.origin + tune.durationMs / 1000);
      const tick = () => {
        if (this.session !== session) return;
        const now = Math.max(session.begin, ctx.currentTime);
        while (session.starts[session.index + 1] <= now) session.index++;
        this.onTick(this.elapsed(session), session.index);
      };
      session.timer = setInterval(tick, 30);
      tick();
    } catch (error) {
      if (this.session !== session) return;
      this.stop();
      throw error;
    }
  }

  elapsed(session) {
    if (session.origin === undefined) return session.offset;
    return clamp((this.context.currentTime - session.origin) * 1000, session.offset, session.tune.durationMs);
  }

  pause() {
    const session = this.session;
    if (!session) return;
    const offset = this.elapsed(session);
    this.stop();
    this.paused = {tune: session.tune, offset};
  }

  async resume() {
    if (this.paused) await this.play(this.paused.tune, this.paused.offset);
  }

  stop() {
    const session = this.session;
    this.session = this.paused = null;
    if (!session?.output) return;
    clearInterval(session.timer);
    const now = this.context.currentTime;
    const gain = session.output.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(0, now + fade);
    session.oscillator.stop(now + fade);
  }
}
