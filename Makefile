CC ?= gcc
CFLAGS ?= -Wall -Wextra -O2
PREFIX ?= /usr/local

.PHONY: all install clean

all: bios-soundplayer-unmute

bios-soundplayer-unmute: bios-soundplayer-unmute.c
	$(CC) $(CFLAGS) -o $@ $<

install: all
	install -Dm755 bios-soundplayer "$(DESTDIR)$(PREFIX)/bin/bios-soundplayer"
	install -Dm755 bios-soundplayer-tui "$(DESTDIR)$(PREFIX)/bin/bios-soundplayer-tui"
	install -Dm755 bios-soundplayer-unmute "$(DESTDIR)$(PREFIX)/bin/bios-soundplayer-unmute"
	install -Dm644 RTTTL.zip "$(DESTDIR)$(PREFIX)/share/bios-soundplayer/RTTTL.zip"

clean:
	rm -f bios-soundplayer-unmute
