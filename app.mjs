import { Beeper, parseTune } from './player.mjs?v=2';
import { loadLibrary } from './library.mjs?v=2';
import { createScreens } from './screen.mjs';

const $ = id => document.getElementById(id);
const list = $('list'), search = $('search'), display = $('display'), scroll = $('scroll');
const format = n => n.toLocaleString('en-US');
const clamp = (n, max) => Math.max(0, Math.min(n, max));
const bundled = location.pathname.includes('/docs/') ? '../RTTTL.zip' : './RTTTL.zip';
let tunes = [], results = [], cursor = 0, first = 0, hover = -1;
let active = null, elapsed = 0, index = -1, paused = false, pendingSeek = null;
let task, notice, loading = 'Loading library…';

await Promise.all([document.fonts.load('400 15px JB'), document.fonts.load('700 15px JB')]).catch(() => {});
const ui = createScreens(display, $('terminal'));
const audio = new Beeper((ms, note) => {
  elapsed = ms;
  index = note;
  drawDeck();
}, stop);

function notify(text) {
  clearTimeout(notice);
  $('message').textContent = text;
  $('message').hidden = false;
  notice = setTimeout(() => { $('message').hidden = true; }, 5200);
}

function drawDeck() {
  const tune = active || results[cursor];
  const state = !tune ? loading || 'No matching tunes' : !active ? 'Ready' : paused ? 'Paused' : 'Playing';
  ui.drawDeck(tune, state, pendingSeek ?? elapsed, index);
}

function drawList() {
  const visible = ui.visible;
  first = clamp(first, results.length - visible);
  ui.drawList(results, first, cursor, active, hover, loading || 'No matches. Change the search terms.');
  const height = ui.rowHeight();
  const space = visible * height;
  const thumb = Math.min(space, Math.max(24, space * visible / Math.max(1, results.length)));
  scroll.style.top = height + 'px';
  scroll.style.height = space + 'px';
  scroll.hidden = results.length <= visible;
  scroll.firstElementChild.style.height = thumb + 'px';
  scroll.firstElementChild.style.top = (space - thumb) * first / Math.max(1, results.length - visible) + 'px';
}

function refresh() {
  drawDeck();
  drawList();
  const text = !active ? 'Play' : paused ? 'Resume' : 'Pause';
  $('play').querySelector('span').textContent = text;
  $('play').querySelector('use').setAttribute('href', active && !paused ? '#pauseIcon' : '#playIcon');
  $('play').classList.toggle('paused', paused);
  $('play').disabled = !active && !results.length;
  $('stop').disabled = !active;
  for (const id of ['next', 'prev', 'random']) $(id).disabled = !results.length;
  $('count').textContent = results.length === tunes.length ? format(tunes.length) : format(results.length) + ' / ' + format(tunes.length);
  const selected = results[cursor];
  list.setAttribute('aria-label', selected ? 'Tunes, ' + selected.title + ', ' + (cursor + 1) + ' of ' + results.length : 'No tunes');
  $('live').textContent = active ? (paused ? 'Paused ' : 'Playing ') + active.title : selected?.title || loading;
  hints();
}
function hints() {
  const phone = list.clientWidth < 700;
  const editing = document.activeElement === search;
  $('instructions').innerHTML = editing ? '<b>Enter</b> Play　 <b>Esc</b> Browse'
    : phone ? 'Tap to select · Tap again to play'
    : '<b>↑↓</b> Browse　 <b>Enter</b> Play　 <b>Space</b> ' + (paused ? 'Resume' : 'Pause')
      + '　 <b>/</b> Search　 <b>S</b> Stop' + (list.clientWidth >= 880 ? '　 <b>N/P</b> Next/prev　 <b>+/−</b> Drive' : '');
}
function reveal() {
  if (cursor < first) first = cursor;
  if (cursor >= first + ui.visible) first = cursor - ui.visible + 1;
}
function select(i) {
  cursor = clamp(i, results.length - 1);
  reveal();
  refresh();
}
function filter() {
  const terms = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
  results = terms.length ? tunes.filter(t => terms.every(word => t.key.includes(word))) : tunes;
  hover = -1;
  first = 0;
  select(0);
}
async function openLibrary(source) {
  task?.abort();
  const request = task = new AbortController();
  const restoring = source === bundled;
  const progress = message => {
    loading = message;
    if (!tunes.length) refresh();
    $('count').textContent = message.match(/[\d,]+/)?.[0] || '…';
  };
  try {
    const next = await loadLibrary(source, progress, request.signal);
    if (request.signal.aborted) return;
    stop();
    tunes = next;
    $('reset').hidden = restoring;
  } catch (error) {
    if (request.signal.aborted) return;
    if (tunes.length) {
      loading = '';
      refresh();
      notify(error.message);
      return;
    }
    // Short diagnostic tones keep audio testable if the ZIP isn't present locally.
    tunes = ['A4', 'C5', 'A5'].map(note => parseTune('Test ' + note + ':d=1,b=60:' + note, 'Diagnostics/' + note + '.rtttl'));
    $('reset').hidden = false;
    notify('Library unavailable. Showing test tones. Open files or retry.');
  }
  loading = '';
  for (const t of tunes) t.key = [t.title, t.source, t.category].join(' ').toLowerCase();
  search.value = '';
  filter();
}

function stop() {
  audio.stop();
  active = null;
  paused = false;
  elapsed = 0;
  index = -1;
  pendingSeek = null;
  refresh();
}
function failed(error) {
  stop();
  notify(error.message || 'Playback unavailable.');
}
function play(tune = results[cursor], offset = 0) {
  if (!tune) return;
  active = tune;
  elapsed = offset;
  paused = false;
  index = -1;
  audio.play(tune, offset).catch(failed);
  refresh();
}
function toggle() {
  if (!active) return play();
  if (paused) audio.resume().catch(failed);
  else audio.pause();
  paused = !paused;
  refresh();
}
function skip(step) {
  if (!results.length) return;
  const playing = results.indexOf(active);
  select(((playing < 0 ? cursor : playing) + step + results.length) % results.length);
  play();
}
function random() {
  if (!results.length) return;
  select((cursor + 1 + Math.floor(Math.random() * (results.length - 1))) % results.length);
  play();
}

function browse() { list.focus({preventScroll:true}); }
const actions = {prev:() => skip(-1), next:() => skip(1), play:toggle, stop, random,
  reset:() => openLibrary(bundled), open:() => $('files').click()};
for (const [id, fn] of Object.entries(actions)) $(id).onclick = () => { browse(); fn(); };
$('files').onchange = event => {
  const files = Array.from(event.target.files);
  if (files.length) openLibrary(files);
  event.target.value = '';
};
$('help').onclick = () => $('keys').showModal();
$('expand').hidden = !document.fullscreenEnabled;
$('expand').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { notify('Full screen is unavailable here.'); }
};
document.onfullscreenchange = () => {
  $('expand').title = document.fullscreenElement ? 'Exit full screen' : 'Full screen';
  $('expand').setAttribute('aria-label', $('expand').title);
};
for (const id of ['drive', 'volume']) {
  const slider = $(id);
  slider.oninput = () => {
    audio[id] = slider.valueAsNumber;
    slider.style.setProperty('--value', (slider.valueAsNumber - Number(slider.min)) / (slider.max - slider.min) * 100 + '%');
    slider.nextElementSibling.value = slider.value + '%';
  };
  slider.oninput();
}
search.oninput = filter;
search.onfocus = search.onblur = hints;
document.addEventListener('keydown', event => {
  if ($('keys').open || event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
  const key = event.key.toLowerCase();
  if (event.target === search) {
    if (['escape', 'enter', 'arrowdown', 'arrowup'].includes(key)) {
      event.preventDefault();
      browse();
      if (key === 'enter') play();
    }
    return;
  }
  if (event.target.type === 'range' && (key.startsWith('arrow') || ['home','end','pageup','pagedown'].includes(key))) return;
  if (event.target.closest('button,a') && [' ', 'enter'].includes(key)) return;
  const keys = {
    arrowdown:() => select(cursor + 1), arrowup:() => select(cursor - 1),
    pageup:() => select(cursor - ui.visible), pagedown:() => select(cursor + ui.visible),
    home:() => select(0), end:() => select(results.length - 1),
    '/':() => { search.focus(); search.select(); }, '?':() => $('keys').showModal(),
    enter:() => play(), ' ':toggle, s:stop, p:actions.prev, n:actions.next, r:random, o:actions.open,
    '+':() => { $('drive').stepUp(); $('drive').oninput(); },
    '-':() => { $('drive').stepDown(); $('drive').oninput(); },
  };
  if (Object.hasOwn(keys, key)) {
    event.preventDefault();
    if (event.repeat && !key.startsWith('arrow') && !['pageup','pagedown','+','-'].includes(key)) return;
    keys[key]();
  }
});

// Map pointer positions to terminal cells. Scrolling browses without starting a tune.
list.onwheel = e => {
  e.preventDefault();
  first += Math.sign(e.deltaY) * Math.min(ui.visible, Math.ceil(Math.abs(e.deltaY) / 36));
  hover = -1;
  drawList();
};
let drag;
list.onpointerdown = event => {
  if (event.button !== 0) return;
  browse();
  list.setPointerCapture(event.pointerId);
  const scrollbar = scroll.contains(event.target);
  drag = {y:event.clientY, start:first, scrollbar, moved:false};
  if (scrollbar) {
    const thumb = scroll.firstElementChild.getBoundingClientRect();
    drag.offset = event.target === scroll ? thumb.height / 2 : event.clientY - thumb.top;
    list.onpointermove(event);
  }
};
list.onpointermove = event => {
  if (!drag) {
    if (event.pointerType !== 'mouse') return;
    const row = ui.rowAt(event.clientY);
    const next = row < 0 || row >= ui.visible ? -1 : first + row;
    if (hover !== next) { hover = next; drawList(); }
    return;
  }
  if (drag.scrollbar) {
    const track = scroll.getBoundingClientRect();
    const ratio = (event.clientY - track.top - drag.offset) / Math.max(1, track.height - scroll.firstElementChild.offsetHeight);
    first = Math.round(ratio * (results.length - ui.visible));
  } else {
    const delta = drag.y - event.clientY;
    if (!drag.moved && Math.abs(delta) < 6) return;
    drag.moved = true;
    first = drag.start + Math.round(delta / ui.rowHeight());
  }
  hover = -1;
  drawList();
};
list.onpointerleave = () => { hover = -1; drawList(); };
list.onpointercancel = () => { drag = null; };
list.onpointerup = event => {
  const row = ui.rowAt(event.clientY);
  if (drag && !drag.scrollbar && !drag.moved && row >= 0 && row < ui.visible && first + row < results.length) {
    if (cursor === first + row) play();
    else select(first + row);
  }
  drag = null;
};

display.onpointerdown = e => {
  const ratio = ui.seekAt(e.clientX, e.clientY);
  if (ratio === null || !active) return;
  display.setPointerCapture(e.pointerId);
  pendingSeek = ratio * active.durationMs;
  drawDeck();
};
display.onpointermove = e => {
  const fraction = ui.seekAt(e.clientX, e.clientY, pendingSeek !== null);
  display.style.cursor = active && fraction !== null ? 'pointer' : 'default';
  if (pendingSeek !== null && active) {
    pendingSeek = fraction * active.durationMs;
    drawDeck();
  }
};
display.onpointercancel = () => { pendingSeek = null; drawDeck(); };
display.onpointerup = () => {
  if (pendingSeek === null || !active) return;
  const ms = pendingSeek;
  pendingSeek = null;
  if (paused) {
    elapsed = ms;
    let end = 0;
    index = active.tones.findIndex(tone => (end += tone.durationMs) > ms);
    audio.paused = {tune:active, offset:ms};
    drawDeck();
  } else play(active, ms);
};

function resize() {
  ui.resize();
  reveal();
  search.placeholder = list.clientWidth < 650 ? 'Search' : 'Search title, group or file';
  refresh();
}
const observer = new ResizeObserver(resize);
observer.observe(list);
observer.observe(display);
resize();
openLibrary(bundled);
window.addEventListener('pagehide', stop);
