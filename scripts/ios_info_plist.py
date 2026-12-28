#!/usr/bin/env python3
"""Puts `src-tauri/Info.ios.plist` into the app, and makes sure it got there.

`tauri ios build` merges that file into the Xcode project by itself; a build that runs `xcodebuild`
directly does not. An app without its keys still starts, but iOS then stops its sound in the background,
never floats its video, kills it when it opens the camera and keeps it off the local network.

    scripts/ios_info_plist.py merge              after `pnpm tauri ios init`: into the Xcode project
    scripts/ios_info_plist.py check <Flow.app>   fails when a key is missing from the built app
"""
import glob
import os
import plistlib
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE = os.path.join(ROOT, "src-tauri", "Info.ios.plist")


def read(path):
    with open(path, "rb") as f:
        return plistlib.load(f)


def merge():
    targets = glob.glob(os.path.join(ROOT, "src-tauri", "gen", "apple", "*_iOS", "Info.plist"))
    if len(targets) != 1:
        sys.exit(f"ios_info_plist: expected one Info.plist in the Xcode project, found {targets}")
    merged = {**read(targets[0]), **read(SOURCE)}
    for env_key, plist_key in (("FLOW_IOS_RELEASE_TAG", "FlowBuildTag"), ("FLOW_IOS_BUILD_SHA", "FlowBuildCommit")):
        value = os.environ.get(env_key, "").strip()
        if value:
            merged[plist_key] = value
    with open(targets[0], "wb") as f:
        plistlib.dump(merged, f)
    print(f"merged {SOURCE} into {targets[0]}")


def check(app):
    built = read(os.path.join(app, "Info.plist"))
    wrong = [key for key, value in read(SOURCE).items() if built.get(key) != value]
    if wrong:
        sys.exit(f"ios_info_plist: {app} lacks {', '.join(wrong)} from Info.ios.plist")
    print(f"{app} has every key of Info.ios.plist")


if sys.argv[1:] == ["merge"]:
    merge()
elif len(sys.argv) == 3 and sys.argv[1] == "check":
    check(sys.argv[2])
else:
    sys.exit(__doc__)
