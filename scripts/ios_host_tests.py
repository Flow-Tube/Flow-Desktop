#!/usr/bin/env python3
"""Make a checkout with the iOS port applied testable with `cargo test --lib` on Linux.

Run after scripts/ios_apply_port.sh, in a copy or in CI. Modules marked
`cfg(any(target_os = "ios", test))` compile in tests everywhere, but many of their commands exist on iOS
only. No test calls a command through Tauri, so all of them are taken out of `generate_handler!`.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

IOS_COMMAND_RE = re.compile(r"^[ \t]*ios_\w+::[\w:]+,\n", re.MULTILINE)


def without_ios_commands(source: str) -> tuple[str, int]:
    """The text of lib.rs without the commands of the ios_* modules, and how many there were."""
    return IOS_COMMAND_RE.subn("", source)


def main() -> int:
    lib = Path(__file__).resolve().parent.parent / "src-tauri" / "src" / "lib.rs"
    source, count = without_ios_commands(lib.read_text(encoding="utf-8"))
    if not count:
        print("ios_host_tests: no iOS commands in lib.rs, is the port applied?", file=sys.stderr)
        return 1
    lib.write_text(source, encoding="utf-8", newline="\n")
    print(f"ios_host_tests: left {count} iOS commands out")
    return 0


if __name__ == "__main__":
    sys.exit(main())
