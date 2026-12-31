#!/usr/bin/env python3
"""Unit tests for scripts/ios_host_tests.py."""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import ios_host_tests  # noqa: E402

LIB = """#[cfg(target_os = "ios")]
mod ios_player;
#[cfg(any(target_os = "ios", test))]
mod ios_carplay;
mod ios_translate;

        #[cfg(target_os = "ios")]
        ios_player::start(app.handle());
        .invoke_handler(tauri::generate_handler![
            ios_player::native_player_open,
            ios_carplay::ios_carplay_init,
            ios_translate::translate_text,
            commands::theme::theme_file_state,
"""


class IosHostTestsTest(unittest.TestCase):
    def test_leaves_out_the_commands_and_nothing_else(self) -> None:
        source, count = ios_host_tests.without_ios_commands(LIB)
        self.assertEqual(count, 3)
        self.assertNotIn("native_player_open", source)
        self.assertNotIn("ios_carplay_init", source)
        self.assertIn("mod ios_carplay;", source)
        self.assertIn("ios_player::start(app.handle());", source)
        self.assertIn("commands::theme::theme_file_state,", source)

    def test_finds_nothing_without_the_port(self) -> None:
        self.assertEqual(ios_host_tests.without_ios_commands("mod pages;\n"), ("mod pages;\n", 0))


if __name__ == "__main__":
    unittest.main()
