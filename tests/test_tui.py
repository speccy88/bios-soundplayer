"""Headless UI checks. No speaker device or bundled archive required."""

import sys
import unittest
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock


launcher = Path(__file__).resolve().parents[1] / "bios-soundplayer-tui"
loader = SourceFileLoader("bios_soundplayer_tui", str(launcher))
tui = module_from_spec(spec_from_loader(loader.name, loader))
sys.modules[loader.name] = tui
loader.exec_module(tui)


class DeckTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        library = Path(directory.name)
        for title in ("Blue tone", "Red alert", "Red tone"):
            (library / f"{title}.rtttl").write_text(f"{title}:d=4,o=5,b=120:a")
        self.app = tui.RtttlDeck(library)
        self.app.run_tune = Mock()

    async def test_resize_keeps_selection_and_controls_visible(self):
        app = self.app
        async with app.run_test(size=(80, 24)) as pilot:
            self.assertGreaterEqual(app.playlist.size.height, 8)
            await pilot.press("down")
            self.assertEqual(app.selected_index(), 1)
            await pilot.resize_terminal(52, 16)
            self.assertEqual(app.selected_index(), 1)
            for selector in ("#playlist", "#search", "#deck", "#play", "#next", "#increase", "#volume"):
                region = app.query_one(selector).region
                self.assertTrue(region.area and app.screen.region.contains_region(region), selector)
            await pilot.press("down")
            self.assertEqual(app.selected_index(), 2)
            initial = app.volume
            await pilot.press("+")
            self.assertGreater(app.volume, initial)
            await pilot.press("-")
            self.assertEqual(app.volume, initial)
            app.run_tune.assert_not_called()

    async def test_multiword_search_and_submit(self):
        app = self.app
        async with app.run_test(size=(80, 24)) as pilot:
            await pilot.press("/", *"red tone")
            self.assertEqual([t.title for t in app.filtered], ["Red tone"])
            app.run_tune.assert_not_called()
            await pilot.press("escape")
            self.assertIs(app.focused, app.query_one("#playlist"))
            self.assertEqual(app.query_one("#search").value, "red tone")
            await pilot.press("/", "enter")
            app.run_tune.assert_called_once_with(app.filtered[0], app.stop_event, app.pause_event)
            self.assertIs(app.focused, app.query_one("#playlist"))

    async def test_no_matches(self):
        app = self.app
        async with app.run_test(size=(52, 16)) as pilot:
            await pilot.press("/", "z", "enter", "down", "enter")
            self.assertEqual(app.filtered, [])
            app.run_tune.assert_not_called()

    async def test_playing_tune_survives_filter_and_finish(self):
        app = self.app
        async with app.run_test(size=(96, 28)) as pilot:
            await pilot.press("end", "enter")
            tune = app.tunes[-1]
            app.post_message(tui.PlayerState(tune, 0, 0))
            await pilot.press("space", "/", *"blue")
            self.assertEqual(len(app.filtered), 1)
            self.assertIs(app.deck.tune, tune)
            self.assertEqual(app.deck.status, "PAUSE")
            self.assertIn("880 Hz", app.deck.render().plain)
            await pilot.press("escape", "space")
            app.post_message(tui.Finished(app.stop_event))
            await pilot.pause()
            self.assertIs(app.deck.tune, app.filtered[0])
            self.assertEqual(app.deck.status, "READY")

    async def test_stop_cancels_pending_track(self):
        app = self.app
        async with app.run_test() as pilot:
            await pilot.press("enter", "n", "s")
            app.post_message(tui.Finished(app.stop_event))
            await pilot.pause()
            app.run_tune.assert_called_once()
            self.assertIsNone(app.playlist.active)
            self.assertEqual(app.deck.status, "STOP")

    async def test_click_and_page_through_large_library(self):
        app = self.app
        async with app.run_test() as pilot:
            app.tunes = app.tunes * 3500
            app.filter_library("")
            await pilot.pause()
            await pilot.press("end")
            self.assertEqual(app.selected_index(), 10499)
            await pilot.resize_terminal(40, 12)
            self.assertEqual(app.playlist.scroll_offset.y + app.playlist.size.height, len(app.tunes))
            await pilot.press("home", "pagedown")
            self.assertEqual(app.selected_index(), app.playlist.size.height)
            await pilot.click("#playlist", offset=(1, 1))
            self.assertEqual(app.selected_index(), app.playlist.scroll_offset.y + 1)
            app.run_tune.assert_not_called()


class DisplayTests(unittest.TestCase):
    def test_pitch_preview_preserves_rests_and_marks_current_note(self):
        tune = tui.load_tune("test.rtttl", "Test:d=4,o=4,b=100:a,p,a5")
        self.assertEqual(tui.pitch_bars(tune, 3, 8, 2), [(1, False), (0, False), (8, True)])
        self.assertEqual(tui.pitch_readout(tune, 0).plain, "A4  440 Hz")
        self.assertEqual(tui.pitch_readout(tune, 1).plain, "Rest")

    def test_wide_characters_and_literal_markup_fit_in_columns(self):
        tune = tui.load_tune("test.rtttl", "[red]" + "曲" * 36 + ":d=4,o=5,b=120:a")
        for width in (39, 52, 79, 95, 120):
            row = tui.playlist_row(width, tune, 1)
            self.assertEqual(row.cell_len, width)
            self.assertIn("[red]", row.plain)
            self.assertTrue(row.plain.endswith("0:00 "))
