#!/usr/bin/env python3
"""Populates the Xcode project's primary AppIcon and all alternate iOS AppIcon asset sets.

Runs after `pnpm tauri ios init --ci` so every Flow icon in `src-tauri/icons/app-icons/source/`
is compiled into `Assets.car` with `ASSETCATALOG_COMPILER_INCLUDE_ALL_APPICON_ASSETS = YES`,
allowing `UIApplication.sharedApplication.setAlternateIconName:` to switch icons at runtime.
"""
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE_DIR = os.path.join(ROOT, "src-tauri", "icons", "app-icons", "source")

# Same alternate icon ids as `src/lib/appIcons.ts` (excluding `"default"` which uses `AppIcon`).
ALTERNATE_ICONS = [
    "flow_red",
    "flow_light",
    "flow_play",
    "amoled",
    "monochrome",
    "ghost",
    "material_you",
    "material_sky",
    "material_mint",
    "expressive_scallop",
    "expressive_segmented",
    "expressive_play",
    "expressive_sky",
    "expressive_mint",
    "expressive_cookie",
    "expressive_oval",
    "expressive_pill",
    # Flow for Android's art icons (src/lib/iosArtIcons.ts, scripts/ios_art_icons.py).
    "clapper",
    "clapper_dark",
    "neon",
    "aurora",
    "mallow",
    "wafer",
    "baklava",
    "gummy",
    "donut",
    "cane",
    "telly",
    "mixtape",
    "bauhaus",
    "tide",
]


def crop_to_safe_zone(svg_text: str) -> str:
    """Crops the 108x108 Android adaptive icon canvas to the 72x72 full-bleed iOS square."""
    cropped, count = re.subn(
        r'viewBox="0 0 108 108"',
        'viewBox="18 18 72 72" width="1024" height="1024"',
        svg_text,
        count=1,
    )
    if count != 1:
        sys.exit("ios_app_icons: unexpected viewBox in alternate icon SVG")
    return cropped


def make_opaque_png(png_path: str) -> None:
    """Strips alpha if Pillow is available so iOS never complains about transparent app icons."""
    try:
        from PIL import Image
    except ImportError:
        return
    img = Image.open(png_path)
    if img.mode != "RGB":
        img.convert("RGB").save(png_path, "PNG")


def populate_primary_icon(xcassets_dir: str) -> None:
    """Replaces Tauri's stock AppIcon set with Assets/ios-icon.png."""
    folder = os.path.join(xcassets_dir, "AppIcon.appiconset")
    contents_path = os.path.join(folder, "Contents.json")
    source_png = os.path.join(ROOT, "Assets", "ios-icon.png")
    if not os.path.exists(contents_path) or not os.path.exists(source_png):
        return

    try:
        from PIL import Image
    except ImportError:
        # On local macOS dev builds without Pillow, use `sips` so every icon size stays crisp.
        with open(contents_path, encoding="utf-8") as f:
            contents = json.load(f)
        for entry in contents.get("images", []):
            base = float(entry["size"].split("x")[0])
            scale = int(entry["scale"].rstrip("x"))
            pixels = round(base * scale)
            name = entry.get("filename") or f"AppIcon-{entry['size']}@{entry['scale']}-{entry['idiom']}.png"
            entry["filename"] = name
            out = os.path.join(folder, name)
            subprocess.run(
                ["sips", "-z", str(pixels), str(pixels), "-s", "format", "png", source_png, "--out", out],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        with open(contents_path, "w", encoding="utf-8") as f:
            json.dump(contents, f, indent=2)
        print(f"wrote primary AppIcon sizes via sips into {folder}")
        return

    with open(contents_path, encoding="utf-8") as f:
        contents = json.load(f)
    source = Image.open(source_png).convert("RGB")
    written = 0
    for entry in contents.get("images", []):
        base = float(entry["size"].split("x")[0])
        scale = int(entry["scale"].rstrip("x"))
        pixels = round(base * scale)
        name = entry.get("filename") or f"AppIcon-{entry['size']}@{entry['scale']}-{entry['idiom']}.png"
        entry["filename"] = name
        source.resize((pixels, pixels), Image.Resampling.LANCZOS).save(os.path.join(folder, name), "PNG")
        written += 1
    if written == 0:
        sys.exit(f"ios_app_icons: {contents_path} lists no images")
    with open(contents_path, "w", encoding="utf-8") as f:
        json.dump(contents, f, indent=2)
    print(f"wrote {written} primary icon sizes into {folder}")


def populate_alternate_icons(xcassets_dir: str) -> None:
    """Generates a single-size 1024x1024 iOS `.appiconset` for each alternate icon."""
    with tempfile.TemporaryDirectory() as work:
        for icon_id in ALTERNATE_ICONS:
            svg_source = os.path.join(SOURCE_DIR, f"{icon_id}.svg")
            if not os.path.exists(svg_source):
                sys.exit(f"ios_app_icons: missing {svg_source}")
            cropped_svg = os.path.join(work, f"{icon_id}.svg")
            with open(svg_source, encoding="utf-8") as f:
                svg_text = crop_to_safe_zone(f.read())
            with open(cropped_svg, "w", encoding="utf-8") as f:
                f.write(svg_text)

            out_dir = os.path.join(work, f"out-{icon_id}")
            subprocess.run(
                ["pnpm", "exec", "tauri", "icon", cropped_svg, "--output", out_dir, "--png", "1024"],
                cwd=ROOT,
                check=True,
                stdout=subprocess.DEVNULL,
            )
            png_src = os.path.join(out_dir, "1024x1024.png")
            make_opaque_png(png_src)

            iconset = os.path.join(xcassets_dir, f"{icon_id}.appiconset")
            os.makedirs(iconset, exist_ok=True)
            filename = f"{icon_id}-1024.png"
            shutil.copyfile(png_src, os.path.join(iconset, filename))
            contents = {
                "images": [
                    {
                        "filename": filename,
                        "idiom": "universal",
                        "platform": "ios",
                        "size": "1024x1024",
                    }
                ],
                "info": {"author": "xcode", "version": 1},
            }
            with open(os.path.join(iconset, "Contents.json"), "w", encoding="utf-8") as f:
                json.dump(contents, f, indent=2)
    print(f"wrote {len(ALTERNATE_ICONS)} alternate iOS appiconsets into {xcassets_dir}")


def enable_all_appicon_assets() -> None:
    """Tells Xcode's asset catalog compiler to embed every `.appiconset` and synthesize CFBundleAlternateIcons."""
    pbxproj_files = glob.glob(os.path.join(ROOT, "src-tauri", "gen", "apple", "*.xcodeproj", "project.pbxproj"))
    if len(pbxproj_files) != 1:
        sys.exit(f"ios_app_icons: expected one project.pbxproj, found {pbxproj_files}")
    pbxproj = pbxproj_files[0]
    with open(pbxproj, encoding="utf-8") as f:
        text = f.read()
    if "ASSETCATALOG_COMPILER_INCLUDE_ALL_APPICON_ASSETS" in text:
        print(f"already enabled alternate appicon assets in {pbxproj}")
        return
    marker = "ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;"
    if marker not in text:
        sys.exit(f"ios_app_icons: {marker} not found in {pbxproj}")
    updated = text.replace(
        marker,
        f"{marker}\n\t\t\t\tASSETCATALOG_COMPILER_INCLUDE_ALL_APPICON_ASSETS = YES;",
    )
    with open(pbxproj, "w", encoding="utf-8") as f:
        f.write(updated)
    print(f"enabled ASSETCATALOG_COMPILER_INCLUDE_ALL_APPICON_ASSETS in {pbxproj}")


def main() -> None:
    found = glob.glob(os.path.join(ROOT, "src-tauri", "gen", "apple", "**", "AppIcon.appiconset"), recursive=True)
    if len(found) != 1:
        sys.exit(f"ios_app_icons: expected one AppIcon.appiconset, found {found}")
    xcassets_dir = os.path.dirname(found[0])
    populate_primary_icon(xcassets_dir)
    populate_alternate_icons(xcassets_dir)
    enable_all_appicon_assets()


if __name__ == "__main__":
    main()
