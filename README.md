# bios-soundplayer

`bios-soundplayer` plays RTTTL melodies through BIOS-style Linux beep hardware.

It was built for machines where startup/BIOS beeps are audible but normal
desktop audio is not the target output. On the HP EliteDesk 800 G5, the working
path is the Conexant HDA codec beep generator.

## Usage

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

## Textual RTTTL Deck

This repo includes a Winamp-inspired terminal music player for large RTTTL
collections:

![bios-soundplayer Textual deck](docs/screenshots/bios-soundplayer-tui.svg)

```sh
./bios-soundplayer-tui
```

The launcher auto-runs itself through `uv` with Textual if Textual is not
installed in the current Python. It uses `/tmp/bios-soundplayer-uv-cache` as the
uv cache so it also works under `sudo` on systems where root cannot write the
user's uv cache.

The bundled `RTTTL.zip` library is part of the source tree. The TUI finds it
automatically when run from the repo, from the current directory, or from the
installed share directory. It supports keyboard search, playlist navigation,
play/pause/stop, previous/next, live note display, progress, and a drive control
that changes the beep duty cycle.

Keyboard controls:

- `Enter`: play highlighted tune.
- `Space`: pause/resume.
- `S`: stop.
- `N` / `P`: next / previous.
- `/`: focus search.
- `+` / `-`: increase/decrease drive.
- `F12`: save `docs/screenshots/bios-soundplayer-tui.svg`.

Generate the README screenshot without entering playback:

```sh
./bios-soundplayer-tui --screenshot docs/screenshots/bios-soundplayer-tui.svg
```

For installed use:

```sh
make
sudo make install
bios-soundplayer-tui
```

The player needs access to low-level sound devices for playback. If your user
cannot open `/dev/snd/hwC0D0`, run the launcher with `sudo`:

```sh
sudo ./bios-soundplayer-tui
```
