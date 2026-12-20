#!/usr/bin/env python3
"""Lets the iOS app import files, a Flow backup above all, from the system file picker.

The dialog plugin returns a picked file as a `file://` URL on iOS, which the backend read as a
path and reported as a damaged backup. `pickedPath` (src/lib/pickedPath.ts) turns it back into one.

Run from the repository root, before `tauri ios build`. Every edit is an exact-text replacement
and the script stops with an error if a snippet is not found.
"""
import sys


def replace(path, old, new, count=1):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    found = text.count(old)
    if found != count:
        sys.exit(f"ios-import: {path}: expected {count} match(es), found {found} for:\n{old}")
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text.replace(old, new))
    print(f"patched {path}")


DIALOGS = "src/lib/dialogs.ts"
replace(
    DIALOGS,
    "import { isTauriEnv } from './api/env';\n",
    "import { isTauriEnv } from './api/env';\nimport { pickedPath } from './pickedPath';\n",
)
replace(
    DIALOGS,
    "      const selected = await open({ directory: true, title });\n"
    "      return typeof selected === 'string' ? selected : null;\n",
    "      const selected = await open({ directory: true, title });\n"
    "      return typeof selected === 'string' ? pickedPath(selected) : null;\n",
)
replace(
    DIALOGS,
    "      const selected = await open({ title, multiple: false, directory: false, filters });\n"
    "      return typeof selected === 'string' ? selected : null;\n",
    "      const selected = await open({ title, multiple: false, directory: false, filters });\n"
    "      return typeof selected === 'string' ? pickedPath(selected) : null;\n",
)
replace(
    DIALOGS,
    "      const selected = await open({ title, multiple: true, directory: false, filters });\n"
    "      return selected ?? [];\n",
    "      const selected = await open({ title, multiple: true, directory: false, filters });\n"
    "      return (selected ?? []).map(pickedPath);\n",
)
