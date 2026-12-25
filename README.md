# bios-soundplayer

[**Open the browser player**](https://speccy88.github.io/bios-soundplayer/) · [Linux setup](#linux-usage) · [Terminal controls](#terminal-player)

BIOS Soundplayer plays RTTTL tunes on Linux through BIOS-style beep hardware
and in the browser through Web Audio. Both versions use the same bundled library.

## Browser player

[![Desktop browser player with pitch chart, playback position and library](docs/screenshots/browser-desktop.png)](https://speccy88.github.io/bios-soundplayer/)

The [GitHub Pages player](https://speccy88.github.io/bios-soundplayer/) uses
xterm.js to draw the terminal and Web Audio to generate square waves through
your browser's audio output. It runs without a Python installation, shell access
or elevated permissions. Playback starts with a tap, click or key press.

1. Search by title, group or filename. Use multiple words to narrow the results.
2. Select a row to preview its pitch pattern. Press **Enter** or tap the selected row to play.
3. Use **Space** to pause or resume and **S** to stop. Drag the time bar to seek.
4. Adjust **Drive** to change how much of each note sounds and **Volume** to change loudness.
5. Choose **Open files** to try your own `.rtttl`, `.txt`, `.bas` or ZIP files. They stay on your device. Use the reload button beside search to restore the bundled library.

### Phone layout

<img src="docs/screenshots/browser-mobile.png" alt="Mobile browser player with touch controls, search and a compact playlist" width="320">

Swipe the list to browse. Tap the keyboard icon for shortcuts. **R** plays a
random result, **O** opens local files, and **?** shows the controls.
The desktop and phone screenshots show the same sample library.

### Run the browser version locally

From the repository root, serve the files over HTTP so the browser can load
the JavaScript modules, archive and library worker.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [http://127.0.0.1:8000/docs/](http://127.0.0.1:8000/docs/).
The browser source lives in [docs](docs/). The [gh-pages branch](https://github.com/speccy88/bios-soundplayer/tree/gh-pages)
publishes those files and `RTTTL.zip` at the site root. The runtime
[dependencies and licenses](docs/vendor/README.md) are included in the repository.

Run the browser module tests with Node.js 20 or newer.

```sh
node --test tests/*.test.mjs
```

## Linux usage

The Linux player targets machines with audible startup beeps. On the HP
EliteDesk 800 G5, the working path is the Conexant HDA codec beep generator.

```sh
sudo ./bios-soundplayer 'nokia:d=4,o=5,b=180:e6,d6,8f#,8g#,c#6,b,8d,8e,b,a'
```

The default backend is `hda-beep`, using `/dev/snd/hwC0D0` and HDA beep node
`0x13`.

If the HDA mixer controls are muted, build and run the unmute helper once:

```sh
make
sudo ./bios-soundplayer-unmute
```

Alternative Linux PC speaker backends are available:

```sh
sudo ./bios-soundplayer --backend console 'scale:d=4,o=5,b=100:c,e,g,c6'
sudo ./bios-soundplayer --backend evdev 'scale:d=4,o=5,b=100:c,e,g,c6'
```

Read a tune from a file:

```sh
sudo ./bios-soundplayer --file tune.rtttl
```

Validate and print parsed notes without playing:

```sh
./bios-soundplayer --dry-run 'scale:d=4,o=5,b=140:c,d,e,f,g,a,b,c6'
```

## Install

```sh
make
sudo make install
```

## Notes

This is not a desktop audio player. It talks to low-level Linux beep interfaces:

- `hda-beep`: HDA codec beep generator through `/dev/snd/hwC0D0`.
- `console`: Linux console `KDMKTONE` ioctl through `/dev/console`.
- `evdev`: PC speaker input event device, usually
  `/dev/input/by-path/platform-pcspkr-event-spkr`.

Most machines require root access for these devices.

## Terminal player

Run the Textual player to browse the bundled RTTTL library. You can search
and preview tunes without opening a sound device.

```sh
./bios-soundplayer-tui
```

![Terminal player showing the active note, progress, and playlist pitch charts](docs/screenshots/bios-soundplayer-tui.svg)

*The 96×28 capture uses a sample library and simulated HDA output.*

Use the arrow keys to preview a tune's title, source, tempo, duration, and
pitch pattern. The chart shows relative pitch from left to right in note
order. Each column represents the highest pitch in that group of notes.
At 96 columns or wider, the playlist also shows a small chart for each tune.
Smaller terminals hide optional columns and switch to compact controls.

Press **Enter** to play. With `hda-beep`, the amber marker follows the current
note and the display shows its name and frequency. The progress bar advances
at note boundaries. While a tune plays, you can browse or filter the list
without changing the playback display. The **▶** marker identifies the
playing tune when it appears in the results.

| Key | Action |
| --- | --- |
| ↑ / ↓, Page Up / Page Down | Browse tunes one row or one page at a time |
| Home / End | Jump to the first or last result |
| Enter | Play the highlighted tune, including from search |
| Space | Start playback or pause and resume HDA playback |
| S | Stop HDA playback |
| N / P | Play the next or previous tune in the filtered list |
| / | Search titles, groups, and filenames using one or more words |
| Esc | Return to the playlist and keep the filter |
| + / − | Adjust the beep duty cycle in five percentage point steps |
| F12 | Save an SVG capture to `docs/screenshots/bios-soundplayer-tui.svg` |
| Q | Quit from the playlist |

You can also click a row to highlight it and click the highlighted row
to play. The transport buttons and drive controls accept mouse clicks.

### Library and setup

The launcher finds `RTTTL.zip` beside the script, in the working directory,
or in the installed share directory. To use another library, supply a ZIP
archive or a directory of extracted tunes.

```sh
./bios-soundplayer-tui /path/to/tunes
```

If Textual is missing from the current Python environment, the launcher uses
`uv` with `/tmp/bios-soundplayer-uv-cache` as its default cache. To install
the player system-wide, run the following commands.

```sh
make
sudo make install
bios-soundplayer-tui
```

Playback requires access to the selected sound device. If your user cannot
open `/dev/snd/hwC0D0`, you can run `sudo ./bios-soundplayer-tui` from the
repository.

### Screenshots and tests

Capture the current library without starting playback.

```sh
./bios-soundplayer-tui --screenshot preview.svg
```

Run the headless UI tests with Textual installed. The tests create temporary
RTTTL files and simulate playback without using a speaker.

```sh
python3 -m unittest discover -s tests -v
```
