#!/usr/bin/env python3
"""Turns code signing off in the generated Xcode project: the IPA is signed on the person's own device.

With `--prebuilt` the project also takes the Rust library that is already in `gen/apple/Externals`
instead of building it through `tauri ios xcode-script` (scripts/ios_local_build.sh).
"""
import glob
import re
import sys

KEYS = "DEVELOPMENT_TEAM|CODE_SIGN_IDENTITY|CODE_SIGN_STYLE|CODE_SIGNING_ALLOWED|CODE_SIGNING_REQUIRED|PROVISIONING_PROFILE_SPECIFIER"
UNSIGNED = (
    "buildSettings = {\n\t\t\t\tCODE_SIGNING_ALLOWED = NO;\n\t\t\t\tCODE_SIGNING_REQUIRED = NO;\n"
    '\t\t\t\tCODE_SIGN_IDENTITY = "";\n\t\t\t\tCODE_SIGN_STYLE = Manual;'
)

path = glob.glob("src-tauri/gen/apple/*.xcodeproj/project.pbxproj")[0]
with open(path, encoding="utf-8") as f:
    text = f.read()
text = re.sub(r'^[ \t]*"?(' + KEYS + r")[^=\n]*=[^;\n]*;[ \t]*\n", "", text, flags=re.M)
text = text.replace("buildSettings = {", UNSIGNED)
if "--prebuilt" in sys.argv:
    text = re.sub(r'^(\s*shellScript = )"pnpm tauri ios xcode-script.*;$', r'\1"true";', text, flags=re.M)
with open(path, "w", encoding="utf-8") as f:
    f.write(text)
print(f"patched {path}")
