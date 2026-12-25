import test from 'node:test';
import assert from 'node:assert/strict';
import { Beeper, parseTune } from '../docs/player.mjs';

test('RTTTL import handles metadata, NUL padding, labels, dotted notes and rests', () => {
  const tune = parseTune('Header:\r\n\x1b[31mAlert_01\x1b[0m:\0 D = 8, O = 4, B = 120 : A., p,\n',
    'Samples/Alert.txt');
  assert.deepEqual(tune, {
    title: 'Alert 01', source: 'Samples/Alert.txt', category: 'Samples', bpm: 120,
    tones: [
      {token: 'A.', frequency: 440, durationMs: 375},
      {token: 'p', frequency: 0, durationMs: 250},
    ],
    durationMs: 625,
  });
});

test('Python-compatible defaults, enharmonics, explicit octave and rounding', () => {
  assert.equal(parseTune('T::a').tones[0].frequency, 1760);
  assert.equal(parseTune('T::a').bpm, 63);
  assert.equal(parseTune('T::c#5').tones[0].frequency, parseTune('T::d_5').tones[0].frequency);
  assert.equal(parseTune('T:b=120:32p').durationMs, 62);
  assert.equal(parseTune('T:b=120:32p.').durationMs, 94);
});

test('invalid, oversized or unsafe input returns null', () => {
  for (const value of [null, '', 'T::', 'T::,,', 'T:x=2:a', 'T:o=-1:a', 'T:d=0:a',
    'T::0p', 'T::p#', 'T:b=0:p', 'T::b#', 'T::a99', 'T::p,' + 'p,'.repeat(4096),
    'T::p' + ' '.repeat(65536)]) {
    assert.equal(parseTune(value), null);
  }
});

// Deterministic audio clock. Tests can fire an old onended after a replacement
// starts, without depending on a sound device or wall-clock time.
class AudioDouble {
  state = 'running';
  currentTime = 0;
  createGain() {
    const gain = {
      setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {},
      setTargetAtTime(value) { this.value = value; },
    };
    return {gain, connect() {}, disconnect() {}};
  }
  createOscillator() {
    return {
      frequency: {setValueAtTime(value) { this.value = value; }},
      connect() {}, disconnect() {}, start(at) { this.startTime = at; },
      stop(at) { this.stopTime = at; },
    };
  }
}

test('pause, resume, seek and replacement preserve timing and ignore stale completions', async t => {
  const tune = parseTune('Test:o=4,b=120:a,p');
  const ticks = [];
  let ends = 0;
  globalThis.AudioContext = AudioDouble;
  const player = new Beeper((ms, index) => ticks.push([ms, index]), () => ends++);
  t.after(() => { player.stop(); delete globalThis.AudioContext; });
  await player.play(tune);
  const first = player.session.oscillator;
  assert.equal(first.type, 'square');
  assert.equal(first.frequency.value, 440);
  assert.equal(first.stopTime - first.startTime, 1);
  player.context.currentTime = first.startTime + 0.25;
  player.pause();
  await player.resume();
  first.onended();
  assert.equal(ends, 0);
  assert.deepEqual(ticks.at(-1), [250, 0]);
  await player.play(tune, 750);
  assert.deepEqual(ticks.at(-1), [750, 1]);
  player.drive = -10;
  player.volume = 0;
  assert.equal(player.drive, 5);
  assert.equal(player.session.output.gain.value, 0);
  player.session.oscillator.onended();
  assert.equal(ends, 1);
  await player.play(tune);
  const last = player.session.oscillator;
  player.stop();
  last.onended();
  assert.equal(ends, 1);
});

test('stop cancels an in-flight audio unlock', async t => {
  let unlock;
  globalThis.AudioContext = class extends AudioDouble {
    state = 'suspended';
    resume() { return new Promise(resolve => { unlock = resolve; }); }
  };
  let ticks = 0;
  const player = new Beeper(() => ticks++);
  t.after(() => { player.stop(); delete globalThis.AudioContext; });
  const pending = player.play(parseTune('Test::p'));
  player.stop();
  unlock();
  await pending;
  assert.equal(ticks, 0);
});

test('a zero-length token preserves the remaining playback and note indices', async t => {
  const tune = parseTune('Short:b=120,o=4:9999p,a');
  assert.deepEqual(tune.tones.map(tone => tone.durationMs), [0, 500]);
  assert.equal(parseTune('Silent:b=120:9999p'), null);
  globalThis.AudioContext = AudioDouble;
  const player = new Beeper();
  t.after(() => { player.stop(); delete globalThis.AudioContext; });
  await player.play(tune);
  assert.equal(player.session.index, 1);
  assert.equal(player.session.oscillator.frequency.value, 440);
});
