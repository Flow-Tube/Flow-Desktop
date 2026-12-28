#!/usr/bin/env python3
"""Puts Flow's Swift code into the generated iOS Xcode project: the CarPlay/Siri backend into the app
target, and the widgets into an extension target of their own.

    scripts/ios_carplay_xcode.py               after `pnpm tauri ios init --ci`, before
                                               scripts/ios_unsigned_project.py
    scripts/ios_carplay_xcode.py sign <Flow.app>   writes the app group into the unsigned binaries

`FlowWidgetExtension.appex` is embedded in the app's `PlugIns/` and needs iOS 17 (buttons in widgets); the
app keeps its iOS 15.0 deployment target, with AppIntents and WidgetKit linked weakly.

App and widgets share files through the app group in `Info.ios.plist` (`FlowAppGroup`). An unsigned build
has no entitlements at all, and AltStore, SideStore and iLoader only register the ones they find in the
binaries, so `sign` adds them with an ad-hoc signature that those tools replace.
"""
import glob
import hashlib
import os
import plistlib
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IOS_SRC = os.path.join(ROOT, "src-tauri", "ios")
APPLE_DIR = os.path.join(ROOT, "src-tauri", "gen", "apple")
APP_PLIST = os.path.join(APPLE_DIR, "flow_iOS", "Info.plist")

WIDGET = "FlowWidgetExtension"
WIDGET_DEPLOYMENT_TARGET = "17.0"

# In both targets: the data the app shares with its widgets, and the buttons' intents.
SHARED_FILES = ["FlowCarPlayShared.swift", "FlowAppIntents.swift", "FlowDownloadActivityAttributes.swift"]
WIDGET_FILES = sorted(os.path.basename(path) for path in glob.glob(os.path.join(IOS_SRC, "widget", "*.swift")))


def fail(message: str) -> None:
    sys.exit(f"ios_carplay_xcode: {message}")


def object_id(name: str) -> str:
    """The same 24 hex digits for the same object on every run."""
    return "F10AC0" + hashlib.sha256(name.encode()).hexdigest()[:18].upper()


def app_group() -> str:
    with open(os.path.join(ROOT, "src-tauri", "Info.ios.plist"), "rb") as f:
        return plistlib.load(f)["FlowAppGroup"]


def insert(text: str, pattern: str, addition: str) -> str:
    """Puts `addition` right behind the first match of `pattern`, which must exist."""
    match = re.search(pattern, text)
    if not match:
        fail(f"the Xcode project has no {pattern!r}")
    return text[: match.end()] + addition + text[match.end() :]


def add_section(text: str, isa: str, body: str) -> str:
    """Adds objects to their section, which a project without any of that kind does not have yet."""
    begin = f"/* Begin {isa} section */\n"
    if begin in text:
        return text.replace(begin, begin + body, 1)
    marker = "\tobjects = {\n"
    if marker not in text:
        fail("the Xcode project has no objects")
    return text.replace(marker, f"{marker}\n{begin}{body}/* End {isa} section */\n", 1)


def build_files(target: str, names: list[str], phase: str = "Sources") -> tuple[str, str]:
    """The PBXBuildFile objects for `names` in `target`, and the lines that list them in a build phase."""
    objects = lines = ""
    for name in names:
        build_id = object_id(f"build {target} {name}")
        objects += (
            f"\t\t{build_id} /* {name} in {phase} */ = {{isa = PBXBuildFile; "
            f"fileRef = {object_id(f'file {name}')} /* {name} */; }};\n"
        )
        lines += f"\t\t\t\t{build_id} /* {name} in {phase} */,\n"
    return objects, lines


def add_source_files(text: str) -> str:
    refs = "".join(
        f"\t\t{object_id(f'file {name}')} /* {name} */ = {{isa = PBXFileReference; lastKnownFileType = sourcecode.swift; "
        f'name = {name}; path = Sources/{folder}/{name}; sourceTree = SOURCE_ROOT; }};\n'
        for folder, names in (("FlowCarPlay", SHARED_FILES), (WIDGET, WIDGET_FILES))
        for name in names
    )
    text = add_section(text, "PBXFileReference", refs)
    objects, lines = build_files("app", SHARED_FILES)
    text = add_section(text, "PBXBuildFile", objects)
    return insert(text, r"isa = PBXSourcesBuildPhase;\s*buildActionMask = \d+;\s*files = \(\n", lines)


def link_weakly(text: str) -> str:
    """The app runs on iOS 15, which has neither framework in full."""

    def patch(match: re.Match) -> str:
        block = match.group(0)
        if "PRODUCT_BUNDLE_IDENTIFIER" not in block or "AppIntents" in block:
            return block
        if "OTHER_LDFLAGS" in block:
            fail("the app target already sets OTHER_LDFLAGS")
        flags = "".join(f'\t\t\t\t\t"-weak_framework",\n\t\t\t\t\t{name},\n' for name in ("ActivityKit", "AppIntents", "WidgetKit"))
        return block.replace(
            "buildSettings = {\n",
            f'buildSettings = {{\n\t\t\t\tOTHER_LDFLAGS = (\n\t\t\t\t\t"$(inherited)",\n{flags}\t\t\t\t);\n',
            1,
        )

    return re.sub(r"buildSettings = \{\n.*?\n\t\t\t\};", patch, text, flags=re.S)


def add_widget_target(text: str) -> str:
    app = re.search(r"\t\t([0-9A-F]{24}) /\* flow_iOS \*/ = \{\n\t\t\tisa = PBXNativeTarget;.*?\n\t\t\};\n", text, re.S)
    project = re.search(r"([0-9A-F]{24}) /\* Project object \*/ = \{", text)
    bundle_id = re.search(r"PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);", text)
    if not app or not project or not bundle_id:
        fail("the app target, the project or its bundle id is missing in the Xcode project")

    target = object_id("target")
    product = object_id("product")
    sources = object_id("sources phase")
    embed = object_id("embed phase")
    embedded = object_id("embedded product")
    proxy = object_id("proxy")
    dependency = object_id("dependency")
    config_list = object_id("config list")

    objects, source_lines = build_files("widget", SHARED_FILES + WIDGET_FILES)
    objects += (
        f"\t\t{embedded} /* {WIDGET}.appex in Embed Foundation Extensions */ = {{isa = PBXBuildFile; "
        f"fileRef = {product} /* {WIDGET}.appex */; settings = {{ATTRIBUTES = (RemoveHeadersOnCopy, ); }}; }};\n"
    )
    text = add_section(text, "PBXBuildFile", objects)
    text = add_section(
        text,
        "PBXFileReference",
        f'\t\t{product} /* {WIDGET}.appex */ = {{isa = PBXFileReference; explicitFileType = "wrapper.app-extension"; '
        f"includeInIndex = 0; path = {WIDGET}.appex; sourceTree = BUILT_PRODUCTS_DIR; }};\n",
    )
    text = insert(
        text,
        r"/\* Products \*/ = \{\s*isa = PBXGroup;\s*children = \(\n",
        f"\t\t\t\t{product} /* {WIDGET}.appex */,\n",
    )
    text = add_section(
        text,
        "PBXSourcesBuildPhase",
        f"\t\t{sources} /* Sources */ = {{\n\t\t\tisa = PBXSourcesBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n"
        f"\t\t\tfiles = (\n{source_lines}\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t}};\n",
    )
    # dstSubfolderSpec 13 is the app's PlugIns folder.
    text = add_section(
        text,
        "PBXCopyFilesBuildPhase",
        f"\t\t{embed} /* Embed Foundation Extensions */ = {{\n\t\t\tisa = PBXCopyFilesBuildPhase;\n"
        f'\t\t\tbuildActionMask = 2147483647;\n\t\t\tdstPath = "";\n\t\t\tdstSubfolderSpec = 13;\n\t\t\tfiles = (\n'
        f"\t\t\t\t{embedded} /* {WIDGET}.appex in Embed Foundation Extensions */,\n\t\t\t);\n"
        f'\t\t\tname = "Embed Foundation Extensions";\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t}};\n',
    )
    text = add_section(
        text,
        "PBXContainerItemProxy",
        f"\t\t{proxy} /* PBXContainerItemProxy */ = {{\n\t\t\tisa = PBXContainerItemProxy;\n"
        f"\t\t\tcontainerPortal = {project.group(1)} /* Project object */;\n\t\t\tproxyType = 1;\n"
        f"\t\t\tremoteGlobalIDString = {target};\n\t\t\tremoteInfo = {WIDGET};\n\t\t}};\n",
    )
    text = add_section(
        text,
        "PBXTargetDependency",
        f"\t\t{dependency} /* PBXTargetDependency */ = {{\n\t\t\tisa = PBXTargetDependency;\n"
        f"\t\t\ttarget = {target} /* {WIDGET} */;\n\t\t\ttargetProxy = {proxy} /* PBXContainerItemProxy */;\n\t\t}};\n",
    )

    app_target = app.group(0)
    patched = app_target.replace("dependencies = (\n", f"dependencies = (\n\t\t\t\t{dependency} /* PBXTargetDependency */,\n", 1)
    patched = re.sub(
        r"(buildPhases = \(\n.*?)(\t\t\t\);)",
        lambda m: f"{m.group(1)}\t\t\t\t{embed} /* Embed Foundation Extensions */,\n{m.group(2)}",
        patched,
        count=1,
        flags=re.S,
    )
    text = text.replace(app_target, patched, 1)
    text = add_section(
        text,
        "PBXNativeTarget",
        f"\t\t{target} /* {WIDGET} */ = {{\n\t\t\tisa = PBXNativeTarget;\n"
        f'\t\t\tbuildConfigurationList = {config_list} /* Build configuration list for PBXNativeTarget "{WIDGET}" */;\n'
        f"\t\t\tbuildPhases = (\n\t\t\t\t{sources} /* Sources */,\n\t\t\t);\n\t\t\tbuildRules = (\n\t\t\t);\n"
        f"\t\t\tdependencies = (\n\t\t\t);\n\t\t\tname = {WIDGET};\n\t\t\tproductName = {WIDGET};\n"
        f"\t\t\tproductReference = {product} /* {WIDGET}.appex */;\n"
        f'\t\t\tproductType = "com.apple.product-type.app-extension";\n\t\t}};\n',
    )
    text = insert(text, r"\n\t\t\ttargets = \(\n[^)]*?(?=\t\t\t\);)", f"\t\t\t\t{target} /* {WIDGET} */,\n")

    configs = names = ""
    for name in ("debug", "release"):
        config = object_id(f"config {name}")
        names += f"\t\t\t\t{config} /* {name} */,\n"
        configs += f"""\t\t{config} /* {name} */ = {{
\t\t\tisa = XCBuildConfiguration;
\t\t\tbuildSettings = {{
\t\t\t\tAPPLICATION_EXTENSION_API_ONLY = YES;
\t\t\t\tARCHS = arm64;
\t\t\t\tINFOPLIST_FILE = "Sources/{WIDGET}/Info.plist";
\t\t\t\tIPHONEOS_DEPLOYMENT_TARGET = {WIDGET_DEPLOYMENT_TARGET};
\t\t\t\tLD_RUNPATH_SEARCH_PATHS = (
\t\t\t\t\t"$(inherited)",
\t\t\t\t\t"@executable_path/Frameworks",
\t\t\t\t\t"@executable_path/../../Frameworks",
\t\t\t\t);
\t\t\t\tPRODUCT_BUNDLE_IDENTIFIER = {bundle_id.group(1)}.widget;
\t\t\t\tPRODUCT_NAME = {WIDGET};
\t\t\t\tSDKROOT = iphoneos;
\t\t\t\tSKIP_INSTALL = YES;
\t\t\t\tSWIFT_ACTIVE_COMPILATION_CONDITIONS = FLOW_WIDGET_EXTENSION;
\t\t\t\tSWIFT_VERSION = 5.0;
\t\t\t\tTARGETED_DEVICE_FAMILY = "1,2";
\t\t\t}};
\t\t\tname = {name};
\t\t}};
"""
    text = add_section(text, "XCBuildConfiguration", configs)
    return add_section(
        text,
        "XCConfigurationList",
        f'\t\t{config_list} /* Build configuration list for PBXNativeTarget "{WIDGET}" */ = {{\n'
        f"\t\t\tisa = XCConfigurationList;\n\t\t\tbuildConfigurations = (\n{names}\t\t\t);\n"
        f"\t\t\tdefaultConfigurationIsVisible = 0;\n\t\t\tdefaultConfigurationName = debug;\n\t\t}};\n",
    )


def copy_sources() -> None:
    for folder, source, names in (
        ("FlowCarPlay", IOS_SRC, SHARED_FILES),
        (WIDGET, os.path.join(IOS_SRC, "widget"), WIDGET_FILES),
    ):
        target = os.path.join(APPLE_DIR, "Sources", folder)
        os.makedirs(target, exist_ok=True)
        for name in names:
            shutil.copyfile(os.path.join(source, name), os.path.join(target, name))


def write_widget_plist() -> None:
    with open(APP_PLIST, "rb") as f:
        app = plistlib.load(f)
    info = {
        "CFBundleDevelopmentRegion": "en",
        "CFBundleDisplayName": "Flow",
        "CFBundleExecutable": "$(EXECUTABLE_NAME)",
        "CFBundleIdentifier": "$(PRODUCT_BUNDLE_IDENTIFIER)",
        "CFBundleInfoDictionaryVersion": "6.0",
        "CFBundleName": "$(PRODUCT_NAME)",
        "CFBundlePackageType": "$(PRODUCT_BUNDLE_PACKAGE_TYPE)",
        # An extension must have the version of its app.
        "CFBundleShortVersionString": app["CFBundleShortVersionString"],
        "CFBundleVersion": app["CFBundleVersion"],
        "FlowAppGroup": app_group(),
        "NSExtension": {"NSExtensionPointIdentifier": "com.apple.widgetkit-extension"},
    }
    with open(os.path.join(APPLE_DIR, "Sources", WIDGET, "Info.plist"), "wb") as f:
        plistlib.dump(info, f)


def wire() -> None:
    projects = glob.glob(os.path.join(APPLE_DIR, "*.xcodeproj", "project.pbxproj"))
    if len(projects) != 1:
        fail(f"expected one project.pbxproj, found {projects}")
    copy_sources()
    write_widget_plist()
    with open(projects[0], encoding="utf-8") as f:
        text = f.read()
    if f"{WIDGET}.appex" in text:
        print(f"ios_carplay_xcode: already wired in {projects[0]}")
        return
    text = add_widget_target(link_weakly(add_source_files(text)))
    with open(projects[0], "w", encoding="utf-8") as f:
        f.write(text)
    print(f"ios_carplay_xcode: patched {projects[0]}")


def sign(app: str) -> None:
    widget = os.path.join(app, "PlugIns", f"{WIDGET}.appex")
    if not os.path.isdir(widget):
        fail(f"{app} has no {WIDGET}.appex")
    # Both must carry the app's version, whatever `tauri ios build` made of it.
    with open(os.path.join(app, "Info.plist"), "rb") as f:
        app_info = plistlib.load(f)
    widget_plist = os.path.join(widget, "Info.plist")
    with open(widget_plist, "rb") as f:
        info = plistlib.load(f)
    for key in ("CFBundleShortVersionString", "CFBundleVersion"):
        info[key] = app_info[key]
    with open(widget_plist, "wb") as f:
        plistlib.dump(info, f, fmt=plistlib.FMT_BINARY)

    with tempfile.NamedTemporaryFile(suffix=".plist") as entitlements:
        plistlib.dump({"com.apple.security.application-groups": [app_group()]}, entitlements)
        entitlements.flush()
        # Inside out: the app's signature covers the extension's.
        for bundle in (widget, app):
            subprocess.run(
                ["codesign", "--force", "--sign", "-", "--entitlements", entitlements.name, "--generate-entitlement-der", bundle],
                check=True,
            )
    print(f"ios_carplay_xcode: wrote the app group {app_group()} into {app}")


if __name__ == "__main__":
    if len(sys.argv) == 1:
        wire()
    elif len(sys.argv) == 3 and sys.argv[1] == "sign":
        sign(sys.argv[2])
    else:
        sys.exit(__doc__)
