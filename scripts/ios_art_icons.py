#!/usr/bin/env python3
"""The art icons of Flow for Android the desktop does not offer, for the iOS app icon picker.

  python3 scripts/ios_art_icons.py <Flow-for-Android checkout>
      Converts each one to src-tauri/icons/app-icons/source/<id>[-nightly].svg, from which ios_app_icons.py makes
      the icon, and to src/assets/app-icons/<id>[-nightly].svg, which the picker shows.

The ids and the order match src/lib/iosArtIcons.ts and scripts/ios_app_icons.py.
"""
import os
import sys

import app_icons
from app_icons import A, Converter, Resources

AAPT = "{http://schemas.android.com/aapt}"
ART_ICONS = [
    "clapper", "clapper_dark", "neon", "aurora", "mallow", "wafer", "baklava",
    "gummy", "donut", "cane", "telly", "mixtape", "bauhaus", "tide",
]


class ArtConverter(Converter):
    """Reads gradients too, which these icons are painted with."""

    def __init__(self, res, icon_id):
        super().__init__(res)
        self.icon_id = icon_id

    def drawable(self, ref):
        """The nightly icons lay their badge over the stable one."""
        root = app_icons.ET.parse(self.res.file("drawable", ref.split("/", 1)[1])).getroot()
        if root.tag != "layer-list":
            return super().drawable(ref)
        return "".join(self.drawable(item.get(A + "drawable")) for item in root.findall("item"))

    def stop(self, item):
        color = item.get(A + "color")
        color = self.res.colors.get(color[len("@color/"):], color) if color.startswith("@color/") else color
        opacity = int(color[1:3], 16) / 255 if len(color) == 9 else 1
        return f'<stop offset="{item.get(A + "offset", "0")}" stop-color="#{color[-6:]}" stop-opacity="{opacity:g}"/>'

    def gradient(self, node, attribute):
        for attr in node.findall(AAPT + "attr"):
            if attr.get("name") != f"android:{attribute}":
                continue
            gradient = attr.find("gradient")
            self.next_id += 1
            name = f"{self.icon_id}-g{self.next_id}"
            value = lambda key: gradient.get(A + key, "0")
            stops = "".join(self.stop(item) for item in gradient.findall("item"))
            if not stops:
                keys = [key for key in ("startColor", "centerColor", "endColor") if gradient.get(A + key)]
                for index, key in enumerate(keys):
                    item = {A + "color": gradient.get(A + key), A + "offset": f"{index / max(1, len(keys) - 1):g}"}
                    stops += self.stop(item)
            if value("type") == "radial":
                shape = f'radialGradient id="{name}" cx="{value("centerX")}" cy="{value("centerY")}" r="{value("gradientRadius")}"'
            else:
                shape = f'linearGradient id="{name}" x1="{value("startX")}" y1="{value("startY")}" x2="{value("endX")}" y2="{value("endY")}"'
            self.defs.append(f'<{shape} gradientUnits="userSpaceOnUse">{stops}</{shape.split(" ", 1)[0]}>')
            return f"url(#{name})"
        return None

    def path(self, node):
        svg = super().path(node)
        fill = self.gradient(node, "fillColor")
        if fill:
            svg = svg.replace('fill="none"', f'fill="{fill}"', 1)
        stroke = self.gradient(node, "strokeColor")
        if stroke:
            extra = f' stroke="{stroke}" stroke-width="{app_icons.number(node, "strokeWidth", 0):g}"'
            for attr, name in (("strokeLineCap", "stroke-linecap"), ("strokeLineJoin", "stroke-linejoin")):
                if node.get(A + attr):
                    extra += f' {name}="{node.get(A + attr)}"'
            svg = svg.replace("/>", f"{extra}/>", 1)
        return svg


def main(flow):
    src = os.path.join(flow, "app", "src")
    for icon_id, nightly in ((icon_id, nightly) for icon_id in ART_ICONS for nightly in (False, True)):
        res = Resources(src, nightly)
        root = app_icons.ET.parse(res.file("mipmap-anydpi-v26", f"ic_launcher_{icon_id}")).getroot()
        converter = ArtConverter(res, icon_id)
        background = res.color(root.find("background").get(A + "drawable"))
        foreground = converter.drawable(root.find("foreground").get(A + "drawable"))
        size = app_icons.CANVAS
        source = (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}"><defs>{"".join(converter.defs)}</defs>'
            f'<rect width="{size}" height="{size}" fill="{background}"/>{foreground}</svg>\n'
        )
        name = f"{icon_id}-nightly.svg" if nightly else f"{icon_id}.svg"
        with open(os.path.join(app_icons.SOURCE, name), "w", encoding="utf-8") as out:
            out.write(source)
        with open(os.path.join(app_icons.PREVIEWS, name), "w", encoding="utf-8") as out:
            out.write(app_icons.plate_svg(source, 256, 4))
    print(f"{len(ART_ICONS)} icons written")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
