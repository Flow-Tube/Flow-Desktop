#!/usr/bin/env python3
"""The app icons Settings > Appearance offers, taken from Flow for Android's launcher icons.

  python3 scripts/app_icons.py import <Flow-for-Android checkout>
      Converts each launcher icon (an adaptive icon: a background colour and vector drawable
      layers on a 108 unit canvas) to src-tauri/icons/app-icons/source/<id>[-nightly].svg.
  python3 scripts/app_icons.py render
      From those sources, writes the picker's previews to src/assets/app-icons/ (with the
      desktop icon's own as "default") and the PNGs the app sets at runtime to
      src-tauri/icons/app-icons/{dock,window}/.

The ids and the order match src/lib/appIcons.ts and src-tauri/src/services/app_icon.rs.
"""
import os
import shutil
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICONS = os.path.join(ROOT, "src-tauri", "icons", "app-icons")
SOURCE = os.path.join(ICONS, "source")
PREVIEWS = os.path.join(ROOT, "src", "assets", "app-icons")

# Flow for Android's launcher aliases (util/AppIcons.kt): our id -> its mipmap name.
ICONS_BY_ID = [
    ("flow_red", "ic_launcher"),
    ("flow_light", "ic_launcher_flow_light"),
    ("flow_play", "ic_launcher_flow_play"),
    ("amoled", "ic_launcher_amoled"),
    ("monochrome", "ic_launcher_monochrome"),
    ("ghost", "ic_launcher_ghost"),
    ("material_you", "ic_launcher_dynamic"),
    ("material_sky", "ic_launcher_material_sky"),
    ("material_mint", "ic_launcher_material_mint"),
    ("expressive_scallop", "ic_launcher_expressive_scallop"),
    ("expressive_segmented", "ic_launcher_expressive_segmented"),
    ("expressive_play", "ic_launcher_expressive_play"),
    ("expressive_sky", "ic_launcher_expressive_sky"),
    ("expressive_mint", "ic_launcher_expressive_mint"),
    ("expressive_cookie", "ic_launcher_expressive_cookie"),
    ("expressive_oval", "ic_launcher_expressive_oval"),
    ("expressive_pill", "ic_launcher_expressive_pill"),
]

A = "{http://schemas.android.com/apk/res/android}"
CANVAS = 108
# A launcher shows the middle 72 units of the 108 unit canvas.
SAFE = 72
SYSTEM_COLORS = {"@android:color/white": "#FFFFFF", "@android:color/black": "#000000", "@android:color/transparent": "none"}


class Resources:
    """Looks up drawables and colours the way a build of one flavour does: its own first, then main."""

    def __init__(self, src, nightly):
        self.dirs = [os.path.join(src, "nightly", "res")] if nightly else []
        self.dirs.append(os.path.join(src, "main", "res"))
        self.colors = {}
        for res in reversed(self.dirs):
            values = os.path.join(res, "values")
            for name in sorted(os.listdir(values)):
                if not name.endswith(".xml"):
                    continue
                for color in ET.parse(os.path.join(values, name)).getroot().iter("color"):
                    self.colors[color.get("name")] = color.text.strip()

    def file(self, folder, name):
        for res in self.dirs:
            path = os.path.join(res, folder, name + ".xml")
            if os.path.exists(path):
                return path
        raise FileNotFoundError(f"{folder}/{name}")

    def color(self, value):
        if value is None:
            return None
        if value in SYSTEM_COLORS:
            return SYSTEM_COLORS[value]
        if value.startswith("@color/"):
            return self.color(self.colors[value[len("@color/"):]])
        if value.startswith("#"):
            hex_ = value[1:]
            if len(hex_) == 8:  # Android puts alpha first.
                alpha, rgb = int(hex_[:2], 16), hex_[2:]
                return f"#{rgb}" if alpha == 255 else f"#{rgb}{hex_[:2]}"
            return value
        raise ValueError(f"unknown colour {value}")


def number(element, name, default):
    value = element.get(A + name)
    return float(value.rstrip("%dp")) if value is not None else default


class Converter:
    def __init__(self, res):
        self.res = res
        self.defs = []
        self.next_id = 0

    def drawable(self, ref):
        name = ref.split("/", 1)[1]
        root = ET.parse(self.res.file("drawable", name)).getroot()
        if root.tag == "vector":
            scale = CANVAS / number(root, "viewportWidth", CANVAS)
            return f'<g transform="scale({scale:g})">{self.children(root)}</g>'
        if root.tag == "inset":
            inset = number(root, "inset", 0) / 100 * CANVAS
            inner = self.drawable(root.get(A + "drawable"))
            shrink = (CANVAS - 2 * inset) / CANVAS
            return f'<g transform="translate({inset:g} {inset:g}) scale({shrink:g})">{inner}</g>'
        raise ValueError(f"unsupported drawable <{root.tag}> in {name}")

    def children(self, element):
        out = []
        nodes = list(element)
        for index, node in enumerate(nodes):
            if node.tag == "clip-path":
                # A clip applies to everything after it in the same group.
                self.next_id += 1
                clip = f"c{self.next_id}"
                self.defs.append(f'<clipPath id="{clip}"><path d="{node.get(A + "pathData")}"/></clipPath>')
                rest = ET.Element("g")
                rest.extend(nodes[index + 1:])
                out.append(f'<g clip-path="url(#{clip})">{self.children(rest)}</g>')
                break
            if node.tag == "group":
                out.append(f'<g transform="{group_transform(node)}">{self.children(node)}</g>')
            elif node.tag == "path":
                out.append(self.path(node))
            else:
                raise ValueError(f"unsupported vector element <{node.tag}>")
        return "".join(out)

    def path(self, node):
        attrs = [f'd="{node.get(A + "pathData")}"']
        fill = self.res.color(node.get(A + "fillColor"))
        attrs.append(f'fill="{fill or "none"}"')
        if node.get(A + "fillType") == "evenOdd":
            attrs.append('fill-rule="evenodd"')
        stroke = self.res.color(node.get(A + "strokeColor"))
        if stroke and stroke != "none":
            attrs.append(f'stroke="{stroke}" stroke-width="{number(node, "strokeWidth", 0):g}"')
            for attr, svg in (("strokeLineCap", "stroke-linecap"), ("strokeLineJoin", "stroke-linejoin")):
                if node.get(A + attr):
                    attrs.append(f'{svg}="{node.get(A + attr)}"')
        for attr, svg in (("fillAlpha", "fill-opacity"), ("strokeAlpha", "stroke-opacity")):
            if node.get(A + attr):
                attrs.append(f'{svg}="{node.get(A + attr)}"')
        return f"<path {' '.join(attrs)}/>"


def group_transform(node):
    tx, ty = number(node, "translateX", 0), number(node, "translateY", 0)
    px, py = number(node, "pivotX", 0), number(node, "pivotY", 0)
    sx, sy = number(node, "scaleX", 1), number(node, "scaleY", 1)
    rotation = number(node, "rotation", 0)
    return f"translate({tx + px:g} {ty + py:g}) rotate({rotation:g}) scale({sx:g} {sy:g}) translate({-px:g} {-py:g})"


def adaptive_svg(src, mipmap, nightly):
    res = Resources(src, nightly)
    root = ET.parse(res.file("mipmap-anydpi-v26", mipmap)).getroot()
    converter = Converter(res)
    background = root.find("background").get(A + "drawable")
    foreground = converter.drawable(root.find("foreground").get(A + "drawable"))
    body = f'<rect width="{CANVAS}" height="{CANVAS}" fill="{res.color(background)}"/>{foreground}'
    defs = f"<defs>{''.join(converter.defs)}</defs>" if converter.defs else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {CANVAS} {CANVAS}">{defs}{body}</svg>\n'


def import_android(flow):
    src = os.path.join(flow, "app", "src")
    os.makedirs(SOURCE, exist_ok=True)
    for icon_id, mipmap in ICONS_BY_ID:
        for nightly in (False, True):
            name = f"{icon_id}-nightly.svg" if nightly else f"{icon_id}.svg"
            with open(os.path.join(SOURCE, name), "w") as out:
                out.write(adaptive_svg(src, mipmap, nightly))
    print(f"{len(ICONS_BY_ID) * 2} sources written to {SOURCE}")


def plate_svg(source, size, margin):
    """The launcher's visible middle of the art on a rounded square, as desktop icons are drawn."""
    art = source[source.index(">") + 1 : source.rindex("</svg>")]
    side = size - 2 * margin
    radius = side * 0.225
    scale = side / SAFE
    offset = (CANVAS - SAFE) / 2
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}">'
        f'<defs><clipPath id="plate"><rect x="{margin:g}" y="{margin:g}" width="{side:g}" height="{side:g}" rx="{radius:g}"/></clipPath></defs>'
        f'<g clip-path="url(#plate)"><g transform="translate({margin:g} {margin:g}) scale({scale:g}) translate({-offset:g} {-offset:g})">{art}</g></g>'
        "</svg>\n"
    )


def rasterize(svg_path, size, out_path, work):
    out_dir = os.path.join(work, "png")
    shutil.rmtree(out_dir, ignore_errors=True)
    subprocess.run(
        ["pnpm", "exec", "tauri", "icon", svg_path, "--output", out_dir, "--png", str(size)],
        cwd=ROOT, check=True, stdout=subprocess.DEVNULL,
    )
    shutil.copyfile(os.path.join(out_dir, f"{size}x{size}.png"), out_path)


def default_previews():
    """Today's desktop icon, cropped to its plate (824 of 1024) so it lines up with the others."""
    desktop = os.path.join(ROOT, "src-tauri", "icons", "source")
    for source, name in (("flow-macos.svg", "default.svg"), ("flow-nightly-macos.svg", "default-nightly.svg")):
        with open(os.path.join(desktop, source)) as f:
            svg = f.read().replace('viewBox="0 0 1024 1024" width="1024" height="1024"', 'viewBox="100 100 824 824"', 1)
        if 'viewBox="100 100 824 824"' not in svg:
            sys.exit(f"{source} no longer starts with the 1024 canvas this crops")
        with open(os.path.join(PREVIEWS, name), "w") as out:
            out.write(svg)


def render():
    os.makedirs(PREVIEWS, exist_ok=True)
    default_previews()
    for kind in ("dock", "window"):
        os.makedirs(os.path.join(ICONS, kind), exist_ok=True)
    with tempfile.TemporaryDirectory() as work:
        for name in sorted(os.listdir(SOURCE)):
            if not name.endswith(".svg"):
                continue
            stem = name[:-4]
            with open(os.path.join(SOURCE, name)) as f:
                source = f.read()
            # Windows and Linux show the icon as drawn, nearly edge to edge.
            window = plate_svg(source, 256, 4)
            with open(os.path.join(PREVIEWS, name), "w") as out:
                out.write(window)
            window_svg = os.path.join(work, "window.svg")
            with open(window_svg, "w") as out:
                out.write(window)
            rasterize(window_svg, 256, os.path.join(ICONS, "window", f"{stem}.png"), work)
            # macOS puts an icon that does not fill Apple's grid on a gray plate: an 824 square in 1024.
            dock_svg = os.path.join(work, "dock.svg")
            with open(dock_svg, "w") as out:
                out.write(plate_svg(source, 1024, 100))
            rasterize(dock_svg, 512, os.path.join(ICONS, "dock", f"{stem}.png"), work)
            print(stem)


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "import":
        import_android(sys.argv[2])
    elif len(sys.argv) == 2 and sys.argv[1] == "render":
        render()
    else:
        sys.exit(__doc__)
