// Two ANSI screens share a palette. The controls between them stay native so that
// touch keyboards, range inputs and file pickers work without terminal escape keys.
const base = '#0c1726', deck = '#0f1c2f', stripe = '#101d2e', band = '#192c43';
const white = '#eff6ff', muted = '#a2b8d3', dim = '#7791b2', mint = '#62ead0';
const blue = '#8bbdff', amber = '#ffcc75', ink = '#081828', shade = '#184050';
const blocks = '·▁▂▃▄▅▆▇█';
const gradient = ['#62ead0', '#43d0cd', '#43b7cd', '#50a2dc', '#598ae4', '#637ddc'];
const rgb = hex => hex.slice(1).match(/../g).map(part => parseInt(part, 16)).join(';');
const esc = '\x1b[';
const sgr = new Map();
function color(text, fg, bg, bold = false) {
  const style = fg + bg + bold;
  if (!sgr.has(style)) sgr.set(style, esc + (bold ? '1' : '22') + ';38;2;' + rgb(fg) + ';48;2;' + rgb(bg) + 'm');
  return sgr.get(style) + text;
}

// Strip terminal control sequences at the data boundary, before ANSI styling.
export function field(value, width) {
  const clean = String(value).normalize('NFC').replace(/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/gu, '');
  let line = '', used = 0;
  for (const ch of clean) {
    const n = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe6f\uff01-\uff60\u{20000}-\u{3ffff}]/u.test(ch) ? 2 : 1;
    if (used + n > width || (used + n === width && line.length + ch.length < clean.length)) {
      if (used < width) { line += '…'; used++; }
      break;
    }
    line += ch;
    used += n;
  }
  return line + ' '.repeat(Math.max(0, width - used));
}
export function time(ms) {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}
function voice(tone) {
  if (!tone.frequency) return 'Rest';
  const midi = Math.round(69 + 12 * Math.log2(tone.frequency / 440));
  return 'C C# D D# E F F# G G# A A# B'.split(' ')[midi % 12] + (Math.floor(midi / 12) - 1) + '  ' + tone.frequency + ' Hz';
}

const plots = new WeakMap();
function pitches(tune, width) {
  let cached = plots.get(tune);
  if (cached?.width === width) return cached;
  const hz = tune.tones.map(t => t.frequency);
  const sounding = hz.filter(Boolean);
  const lo = Math.min(...sounding), hi = Math.max(...sounding);
  const range = !sounding.length ? 'Rests' : (hi === lo ? hi : lo + '–' + hi) + ' Hz';
  const levels = [];
  for (let x = 0; x < width; x++) {
    const start = Math.floor(x * hz.length / width);
    const end = Math.max(start + 1, Math.floor((x + 1) * hz.length / width));
    const freq = Math.max(...hz.slice(start, end));
    levels.push(!freq ? 0 : hi === lo ? 0.56 : 0.16 + 0.84 * Math.log2(freq / lo) / Math.log2(hi / lo));
  }
  cached = {width, range, levels};
  plots.set(tune, cached);
  return cached;
}

function screen(element, background) {
  const term = new window.Terminal({
    fontFamily: 'JB, monospace', fontSize: 15, lineHeight: background === deck ? 1 : 1.34, scrollback: 0,
    disableStdin: true, allowTransparency: false, theme: {background, foreground: white},
  });
  const fit = new window.FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(element);
  element.querySelector('textarea').tabIndex = -1;
  let previous = [];
  return {
    term,
    resize(size) {
      term.options.fontSize = size;
      fit.fit();
      previous = [];
    },
    draw(lines) {
      let data = '';
      for (let i = 0; i < term.rows; i++) {
        const line = lines[i] || '';
        if (line !== previous[i]) {
          data += esc + (i + 1) + ';1H' + esc + '0m' + esc + '2K' + line;
          previous[i] = line;
        }
      }
      if (data) term.write(esc + '?25l' + esc + '?7l' + data + esc + '0m');
    },
    rect() { return element.querySelector('.xterm-screen').getBoundingClientRect(); },
  };
}

export function createScreens(display, terminal) {
  const top = screen(display, deck);
  const list = screen(terminal, base);
  let seek;
  function resize() {
    const width = display.clientWidth;
    const size = width < 370 ? 12 : width < 560 ? 14 : width < 760 ? 14 : width < 950 ? 14 : width < 1100 ? 15 : 16;
    top.resize(display.clientHeight < 100 ? 12 : size);
    list.resize(size);
  }

  function drawDeck(tune, status, elapsed, index) {
    seek = null;
    const {cols, rows} = top.term;
    if (!tune) {
      const lines = [];
      lines[Math.floor(rows / 2)] = color(field('  ' + status, cols), muted, deck);
      top.draw(lines);
      return;
    }
    const pad = cols < 72 ? 2 : 3;
    const width = cols - 2 * pad;
    const split = width >= 66, compact = rows <= 5;
    const gap = 5;
    const left = split ? Math.floor((width - gap) * 0.54) : width;
    const right = split ? width - left - gap : width;
    const {levels, range} = pitches(tune, right);
    const live = index >= 0 ? voice(tune.tones[index]) : range;
    const label = ' ' + status.toUpperCase() + ' ';
    const count = (index >= 0 ? (index + 1) + '/' : '') + tune.tones.length;
    const detail = '  ' + tune.bpm + ' BPM  ·  ' + count + (tune.tones.length === 1 ? ' note' : ' notes');
    const info = [
      color(label, ink, status === 'Paused' ? amber : mint, true) + color(field(detail, left - label.length), muted, deck),
      color(field(tune.title, left), white, deck, true),
    ];
    if (!compact && (split || rows >= 10)) info.push(color(field(tune.source, left), muted, deck));
    if (!compact && split && rows >= 6) {
      let notes = color('RTTTL  ', dim, deck), used = 7;
      for (let i = Math.max(0, index - 3); i < tune.tones.length; i++) {
        const token = tune.tones[i].token + '  ';
        if (used + token.length > left - 1) { notes += color('…', dim, deck); used++; break; }
        notes += color(token, i === index ? amber : blue, deck, i === index);
        used += token.length;
      }
      info.push(notes + ' '.repeat(left - used));
    }
    const start = time(elapsed), end = time(Math.round(tune.durationMs / 1000) * 1000);
    const length = Math.max(1, left - start.length - end.length - 4);
    const filled = Math.min(length, Math.round(length * elapsed / tune.durationMs));
    const bar = color(start + '  ', mint, deck, true) + color('━'.repeat(filled), mint, deck)
      + color('─'.repeat(length - filled), '#486583', deck) + color('  ' + end, muted, deck);
    const graph = [color(field('PITCH', right - live.length), blue, deck, true)
      + color(live, index >= 0 ? amber : muted, deck, index >= 0)];
    const height = Math.min(6, split ? Math.max(info.length, rows - 3) : rows - info.length - 3);
    for (let y = 0; y < height; y++) {
      let line = '';
      for (let x = 0; x < right; x++) {
        const a = Math.floor(x * tune.tones.length / right);
        const b = Math.max(a + 1, Math.floor((x + 1) * tune.tones.length / right));
        const active = index >= a && index < b;
        const part = Math.min(8, Math.max(0, Math.round(levels[x] * height * 8) - (height - 1 - y) * 8));
        line += color(blocks[part], active ? amber : part ? gradient[y] : '#293e58', deck);
      }
      graph.push(line);
    }
    const blank = ' '.repeat(left);
    const lines = [];
    if (split) {
      if (info.length < graph.length - 1) info.splice(1, 0, blank);
      while (info.length < graph.length - 1) info.push(blank);
      info.push(bar);
      for (let i = 0; i < info.length; i++) lines.push(info[i] + ' '.repeat(gap) + (graph[i] || ''));
    } else {
      lines.push(...info);
      if (rows >= info.length + 2) lines.push(...graph);
      lines.push(bar);
    }
    const margin = Math.max(0, Math.floor((rows - lines.length) / 2));
    seek = {row:margin + lines.length - 1, x:pad + start.length + 2, length};
    top.draw([...Array(margin).fill(''), ...lines.map(line => ' '.repeat(pad) + line)]);
  }

  function drawList(tunes, first, cursor, active, hover, message) {
    const {cols, rows} = list.term;
    const num = cols >= 56 ? 7 : 0;
    const plot = cols >= 94 ? Math.floor(cols / 6) : 0;
    const group = cols >= 62 ? Math.floor(cols / 5) : 0;
    const notes = cols >= 44 ? 8 : 0;
    const title = cols - num - group - plot - notes - 12;
    const lines = [];
    for (let i = -1; i < rows - 1 && i + first < tunes.length; i++) {
      const header = i === -1, position = first + i;
      const tune = header ? null : tunes[position];
      const selected = !header && cursor === position;
      const playing = !header && tune === active;
      const bg = header ? band : selected ? mint : hover === position ? '#213650' : position % 2 ? stripe : base;
      const fg = header ? muted : selected ? ink : playing ? mint : white;
      const secondary = selected ? shade : muted;
      const cell = (value, size, tint = fg) => color(field(value, size), tint, bg, selected || header);
      let line = cell(playing ? ' ▶ ' : selected ? ' › ' : '   ', 3);
      if (num) line += cell((header ? '#' : String(position + 1)).padStart(5) + '  ', num, selected ? shade : dim);
      line += cell(header ? 'TITLE' : tune.title, title);
      if (group) line += cell('  ' + (header ? 'GROUP' : tune.category), group, secondary);
      if (plot) {
        const shape = header ? 'PITCH' : pitches(tune, plot - 2).levels.map(n => blocks[Math.round(n * 6)]).join('');
        line += cell('  ' + shape, plot, selected ? shade : header ? muted : playing ? mint : '#6189af');
      }
      if (notes) line += cell((header ? 'NOTES' : String(tune.tones.length)).padStart(notes), notes, secondary);
      line += cell((header ? 'TIME' : time(Math.round(tune.durationMs / 1000) * 1000)).padStart(7) + '  ', 9);
      lines.push(line);
    }
    if (!tunes.length) lines.push('', color(field('  ' + message, cols), muted, base));
    list.draw(lines);
  }

  return {
    resize, drawList, drawDeck,
    get visible() { return Math.max(1, list.term.rows - 1); },
    rowHeight() { return list.rect().height / list.term.rows; },
    rowAt(y) { return Math.floor((y - list.rect().top) / this.rowHeight()) - 1; },
    seekAt(x, y, dragging = false) {
      if (!seek) return null;
      const r = top.rect();
      const row = (y - r.top) / r.height * top.term.rows;
      const percent = ((x - r.left) / r.width * top.term.cols - seek.x) / seek.length;
      if (!dragging && (Math.abs(row - seek.row - .5) > 1 || percent < -.04 || percent > 1.04)) return null;
      return Math.max(0, Math.min(1, percent));
    },
  };
}
