#!/usr/bin/env python3
"""Generates an iOS OTA manifest.plist for `itms-services://` installation of a signed IPA.

Usage:
    python3 scripts/ios_ota_manifest.py <ipa_url> <bundle_id> <version> <title> <output_path>
"""
import plistlib
import sys


def build_manifest(ipa_url: str, bundle_id: str, version: str, title: str) -> dict:
    if not ipa_url.startswith("https://"):
        raise ValueError("OTA manifest IPA URL must use https://")
    return {
        "items": [
            {
                "assets": [
                    {
                        "kind": "software-package",
                        "url": ipa_url,
                    }
                ],
                "metadata": {
                    "bundle-identifier": bundle_id,
                    "bundle-version": version,
                    "kind": "software",
                    "title": title,
                },
            }
        ]
    }


def main(argv: list[str]) -> int:
    if len(argv) != 6:
        sys.stderr.write(__doc__ or "")
        return 2
    _, ipa_url, bundle_id, version, title, output_path = argv
    manifest = build_manifest(ipa_url, bundle_id, version, title)
    with open(output_path, "wb") as handle:
        plistlib.dump(manifest, handle, fmt=plistlib.FMT_XML, sort_keys=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
