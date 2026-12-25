// The page imports this module and also starts it as a dedicated module worker.
import { unzipSync } from './vendor/fflate.mjs';
import { parseTune } from './player.mjs?v=2';

const MiB = 1024 * 1024;
const maxInput = 32 * MiB;
const utf8 = new TextDecoder('utf-8', { fatal: true });
const latin1 = new TextDecoder('iso-8859-1');

function decode(bytes) {
  try {
    return utf8.decode(bytes);
  } catch {
    return latin1.decode(bytes);
  }
}

function supported(path) {
  return /\.(txt|bas|rtttl)$/i.test(path) && !/(^|[/\\])(__MACOSX[/\\]|\._)/.test(path);
}

async function readLibrary(source, send) {
  let files = source;
  if (typeof source === 'string') {
    send({ progress: 'Loading library…' });
    const response = await fetch(source);
    if (!response.ok) throw new Error(`Library request failed (HTTP ${response.status}).`);
    if (+response.headers.get('content-length') > maxInput) throw new Error('Library exceeds 32 MiB.');
    const name = new URL(source).pathname.split('/').pop();
    files = [new File([await response.blob()], name)];
  }
  if (files.length > 50000 || files.reduce((size, file) => size + file.size, 0) > maxInput) {
    throw new Error('Choose at most 50,000 files and 32 MiB per import.');
  }

  let entries = 0, expanded = 0, count = 0, notes = 0;
  let batch = [], batchNotes = 0;

  // fflate calls the filter before allocating each uncompressed member.
  function accept({ name, originalSize, size, compression }) {
    if (++entries > 50000) throw new Error('Too many archive entries.');
    if (!supported(name) || name.length > 1024 || originalSize > 256 * 1024) return false;
    if (compression === 0 && size !== originalSize) throw new Error('Invalid stored file size.');
    expanded += originalSize;
    if (expanded > 64 * MiB) throw new Error('Expanded library exceeds 64 MiB.');
    return true;
  }

  function flush() {
    send({ batch, progress: `Read ${count.toLocaleString('en-US')} tunes` });
    batch = [];
    batchNotes = 0;
  }

  function add(path, bytes) {
    const tune = parseTune(decode(bytes), path);
    if (!tune) return;
    notes += tune.tones.length;
    if (notes > 2000000) throw new Error('Library exceeds 2 million notes.');
    batch.push(tune);
    batchNotes += tune.tones.length;
    count++;
    // Release parsed notes in small batches instead of cloning the whole library.
    if (batch.length >= 200 || batchNotes >= 16000) flush();
  }

  send({ progress: 'Reading tunes…' });
  for (const file of files) {
    const name = file.webkitRelativePath || file.name;
    if (/\.zip$/i.test(name)) {
      const archive = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: accept });
      for (const path of Object.keys(archive)) {
        add(path, archive[path]);
        delete archive[path];
      }
    } else if (accept({ name, originalSize: file.size })) {
      add(name, new Uint8Array(await file.arrayBuffer()));
    }
  }
  if (!count) throw new Error('No valid RTTTL tunes found.');
  if (batch.length) flush();
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = async ({ data }) => {
    try {
      await readLibrary(data, message => self.postMessage(message));
      self.postMessage({ done: true });
    } catch (error) {
      self.postMessage({ error: error.message || 'Unable to read the library.' });
    }
  };
}

async function runWorker(source, receive, signal) {
  const worker = new Worker(import.meta.url, { type: 'module' });
  let abort;
  try {
    await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal?.addEventListener('abort', abort, { once: true });
      worker.onerror = event => reject(new Error(event.message || 'Unable to load library worker.'));
      worker.onmessageerror = () => reject(new Error('Unable to receive library data.'));
      worker.onmessage = ({ data }) => {
        if (data.error) reject(new Error(data.error));
        else if (data.done) resolve();
        else {
          try { receive(data); } catch (error) { reject(error); }
        }
      };
      worker.postMessage(source);
    });
  } finally {
    signal?.removeEventListener('abort', abort);
    worker.terminate();
  }
}

function compare(a, b) {
  for (const field of ['category', 'title', 'source']) {
    const x = a[field].toLowerCase(), y = b[field].toLowerCase();
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/** Read a library URL or a list of local files. Local files never leave this device. */
export async function loadLibrary(source, onProgress = () => {}, signal) {
  signal?.throwIfAborted();
  const input = typeof source === 'string' ? new URL(source, globalThis.document?.baseURI).href : Array.from(source);
  const tunes = [];
  function receive({ batch, progress }) {
    if (batch) tunes.push(...batch);
    onProgress(progress);
  }
  if (typeof Worker === 'undefined') await readLibrary(input, receive);
  else await runWorker(input, receive, signal);
  return tunes.sort(compare);
}
