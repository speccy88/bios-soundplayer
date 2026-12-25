import test from 'node:test';
import assert from 'node:assert/strict';
import { File } from 'node:buffer';
import { zipSync, strToU8 } from '../docs/vendor/fflate.mjs';
import { loadLibrary } from '../docs/library.mjs';

const tone = strToU8('Test_tone:d=4,o=4,b=120:a');

test('imports ZIP and loose files, ignores metadata, and sorts like the TUI', async () => {
  const zip = zipSync({
    'Z/one.bas': tone,
    'A/b.TXT': tone,
    'A/a.rtttl': tone,
    'A/._hidden.txt': tone,
    '__MACOSX/one.txt': tone,
    'A/not-a-tune.txt': strToU8('no RTTTL here'),
    'A/data.bin': tone,
    'A/large.txt': new Uint8Array(300000),
  });
  const files = [new File([zip], 'test.ZIP'), new File([tone], 'loose.rtttl')];
  const tunes = await loadLibrary(files);
  assert.deepEqual(tunes.map(t => t.source), ['A/a.rtttl', 'A/b.TXT', 'loose.rtttl', 'Z/one.bas']);
  assert.equal(tunes[0].title, 'Test tone');
  assert.equal(tunes[0].tones[0].frequency, 440);
});

test('supports Latin-1 files and Windows paths', async () => {
  const file = new File([new Uint8Array([0xc9]), 'cho::p'], 'Test\\name.bas');
  const [tune] = await loadLibrary([file]);
  assert.equal(tune.title, 'Écho');
  assert.equal(tune.category, 'Test');
  assert.equal(tune.source, 'Test/name.bas');
});

test('imports a bundled ZIP in batches without making real HTTP requests', async t => {
  const entries = Array.from({ length: 401 }, (_, i) => [`test/${i}.txt`, tone]);
  const zip = zipSync(Object.fromEntries(entries), {level: 0});
  t.mock.method(globalThis, 'fetch', async () => new Response(zip));
  const progress = [];
  const tunes = await loadLibrary('https://example.invalid/sample.zip', step => progress.push(step));
  assert.equal(tunes.length, 401);
  assert.ok(progress.some(step => step.includes('200')));
  assert.ok(progress.at(-1).includes('401'));
});

test('reports missing, oversized, invalid, and cancelled imports', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, {status: 404}));
  await assert.rejects(loadLibrary('https://example.invalid/absent.zip'), /404/);
  await assert.rejects(loadLibrary([{size: 33 * 1024 * 1024}]), /32 MiB/);
  await assert.rejects(loadLibrary([new File([tone], 'corrupt.zip')]), /zip/i);
  await assert.rejects(loadLibrary([]), /No valid RTTTL/);
  const cancel = new AbortController();
  cancel.abort();
  await assert.rejects(loadLibrary([], undefined, cancel.signal), {name: 'AbortError'});
});
