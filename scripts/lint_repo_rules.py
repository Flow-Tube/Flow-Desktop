#!/usr/bin/env python3
"""Enforce recurring Flow for iOS repository rules as automated checks.

Run directly (`python3 scripts/lint_repo_rules.py`) or via `./check`.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

PLACEHOLDER_RE = re.compile(r"\{[a-zA-Z0-9_]+\}|%[sd@]|%\d+\$[sd@]")
MIGRATION_RE = re.compile(r"^(\d{4})_[a-z0-9_]+\.sql$")
# "Sie", "Ihnen" and "Ihr" with a capital inside a sentence are the formal address.
FORMAL_GERMAN_RE = re.compile(r"(?<=[a-zäöüß,] )(?:Sie|Ihnen|Ihr(?:e[nmrs]?)?)\b")
LOG_CALL_RE = re.compile(
    r"(console\.(?:log|info|warn|error|debug)\s*\(|"
    r"(?:tracing|log)::(?:trace|debug|info|warn|error)!\s*\(|"
    r"\b(?:println|eprintln|dbg)!\s*\()"
)
SECRET_IDENT_RE = re.compile(
    r"\b(po_?token|botguard_?token|integrity_?token|encryption_?key|"
    r"pairing_?key|sync_?secret|private_?key|refresh_?token|access_?token)\b",
    re.IGNORECASE,
)


def check_ios_strings(root: Path) -> list[str]:
    violations: list[str] = []
    strings_dir = root / "ios-strings"
    en_path = strings_dir / "en.json"
    de_path = strings_dir / "de.json"
    de_shared_path = strings_dir / "de-shared.json"

    try:
        en = json.loads(en_path.read_text(encoding="utf-8"))
        de = json.loads(de_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return [f"ios-strings: failed to parse en.json/de.json: {exc}"]

    if not isinstance(en, dict) or not isinstance(de, dict):
        return ["ios-strings: en.json and de.json must be JSON objects"]

    missing_de = sorted(set(en) - set(de))
    extra_de = sorted(set(de) - set(en))
    if missing_de:
        violations.append(f"ios-strings/de.json missing keys present in en.json: {', '.join(missing_de)}")
    if extra_de:
        violations.append(f"ios-strings/de.json has keys absent from en.json: {', '.join(extra_de)}")

    for label, data in (("en.json", en), ("de.json", de)):
        for key, value in sorted(data.items()):
            if not isinstance(value, str) or not value.strip():
                violations.append(f"ios-strings/{label}: key '{key}' must be a non-empty string")

    for key in sorted(set(en) & set(de)):
        en_val, de_val = en[key], de[key]
        if isinstance(en_val, str) and isinstance(de_val, str):
            en_ph = sorted(PLACEHOLDER_RE.findall(en_val))
            de_ph = sorted(PLACEHOLDER_RE.findall(de_val))
            if en_ph != de_ph:
                violations.append(
                    f"ios-strings: placeholder mismatch for '{key}' (en={en_ph}, de={de_ph})"
                )

    if de_shared_path.exists():
        try:
            de_shared = json.loads(de_shared_path.read_text(encoding="utf-8"))
            if not isinstance(de_shared, dict):
                violations.append("ios-strings/de-shared.json must be a JSON object")
            else:
                for key, value in sorted(de_shared.items()):
                    if not isinstance(value, str) or not value.strip():
                        violations.append(
                            f"ios-strings/de-shared.json: key '{key}' must be a non-empty string"
                        )
        except (OSError, json.JSONDecodeError) as exc:
            violations.append(f"ios-strings/de-shared.json invalid JSON: {exc}")

    return violations


def check_german_complete(root: Path) -> list[str]:
    """Every text of the app has a German one, in its own de.json or in ios-strings/de-shared.json."""
    locale_dir = root / "src" / "lib" / "i18n"
    try:
        en = json.loads((locale_dir / "strings.json").read_text(encoding="utf-8"))
        de = json.loads((locale_dir / "locales" / "de.json").read_text(encoding="utf-8"))
        shared = json.loads((root / "ios-strings" / "de-shared.json").read_text(encoding="utf-8"))
        fixes = json.loads((root / "ios-strings" / "de-fixes.json").read_text(encoding="utf-8"))
        ios = json.loads((root / "ios-strings" / "de.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return [f"i18n: failed to parse the shared strings: {exc}"]

    violations = [
        f"ios-strings/de-shared.json: no German text for '{key}' ({en[key]!r})"
        for key in sorted(set(en) - set(de) - set(shared))
    ]
    violations += [
        f"ios-strings/de-shared.json: '{key}' is not in src/lib/i18n/strings.json"
        for key in sorted(set(shared) - set(en))
    ]
    violations += [
        f"ios-strings/de-fixes.json: '{key}' corrects nothing in src/lib/i18n/locales/de.json"
        for key in sorted(set(fixes) - set(de))
    ]
    for name, texts in (("de-shared.json", shared), ("de-fixes.json", fixes)):
        for key in sorted(set(texts) & set(en)):
            en_ph = sorted(PLACEHOLDER_RE.findall(en[key]))
            de_ph = sorted(PLACEHOLDER_RE.findall(texts[key]))
            if en_ph != de_ph:
                violations.append(
                    f"ios-strings/{name}: placeholder mismatch for '{key}' (en={en_ph}, de={de_ph})"
                )
    for key, text in sorted({**shared, **de, **fixes, **ios}.items()):
        if FORMAL_GERMAN_RE.search(text):
            violations.append(f"German text '{key}' says Sie instead of du, correct it in ios-strings: {text}")
    return violations


def check_swift_safe_dictionaries(root: Path) -> list[str]:
    violations: list[str] = []
    ios_dir = root / "src-tauri" / "ios"
    if not ios_dir.exists():
        return violations
    for path in sorted(ios_dir.rglob("*.swift")):
        for line_no, line in enumerate(path.read_text(encoding="utf-8", errors="ignore").splitlines(), 1):
            stripped = line.lstrip()
            if stripped.startswith("//"):
                continue
            if "Dictionary(uniqueKeysWithValues:" in line:
                rel = path.relative_to(root).as_posix()
                violations.append(
                    f"{rel}:{line_no}: avoid crashing Dictionary(uniqueKeysWithValues:) on bridge data; "
                    "use Dictionary(..., uniquingKeysWith:)"
                )
    return violations


def check_no_secret_logging(root: Path) -> list[str]:
    violations: list[str] = []
    targets = [
        (root / "src", (".ts", ".tsx")),
        (root / "src-tauri" / "src", (".rs",)),
    ]
    for base, exts in targets:
        if not base.exists():
            continue
        for path in sorted(base.rglob("*")):
            if not path.is_file() or path.suffix not in exts:
                continue
            if path.name.endswith((".test.ts", ".test.tsx")):
                continue
            for line_no, line in enumerate(path.read_text(encoding="utf-8", errors="ignore").splitlines(), 1):
                stripped = line.lstrip()
                if stripped.startswith(("//", "/*", "*")):
                    continue
                if LOG_CALL_RE.search(line) and SECRET_IDENT_RE.search(line):
                    rel = path.relative_to(root).as_posix()
                    violations.append(
                        f"{rel}:{line_no}: potential logging of secret/token material ({stripped[:80]})"
                    )
    return violations


def check_migrations(root: Path) -> list[str]:
    violations: list[str] = []
    mig_dir = root / "src-tauri" / "migrations"
    if not mig_dir.exists():
        return violations
    files = sorted(p.name for p in mig_dir.glob("*.sql"))
    numbers: list[int] = []
    for name in files:
        match = MIGRATION_RE.match(name)
        if not match:
            violations.append(f"src-tauri/migrations/{name}: must match NNNN_snake_case.sql")
            continue
        numbers.append(int(match.group(1)))

    if numbers:
        expected = list(range(1, len(numbers) + 1))
        if numbers != expected:
            violations.append(
                f"src-tauri/migrations: expected strictly consecutive numbering 0001..{len(numbers):04d}, "
                f"got {numbers}"
            )
    return violations


def check_ios_patch_pipeline(root: Path) -> list[str]:
    violations: list[str] = []
    apply_sh = root / "scripts" / "ios_apply_port.sh"
    if not apply_sh.exists():
        return violations
    root_scripts = sorted(p.stem for p in root.glob("ios-*.py"))
    sh_scripts = sorted(set(re.findall(r"\bios-[a-z0-9-]+\b", apply_sh.read_text(encoding="utf-8"))))

    orphaned = sorted(set(root_scripts) - set(sh_scripts))
    missing = sorted(set(sh_scripts) - set(root_scripts))
    if orphaned:
        violations.append(
            f"ios-*.py scripts not registered in scripts/ios_apply_port.sh: {', '.join(orphaned)}"
        )
    if missing:
        violations.append(
            f"scripts/ios_apply_port.sh references missing scripts: {', '.join(missing)}"
        )
    return violations


def lint_repo(root: Path) -> list[str]:
    violations: list[str] = []
    for check in (
        check_ios_strings,
        check_german_complete,
        check_swift_safe_dictionaries,
        check_no_secret_logging,
        check_migrations,
        check_ios_patch_pipeline,
    ):
        violations.extend(check(root))
    return violations


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    violations = lint_repo(root)
    if violations:
        print("Repository lint rule violations found:", file=sys.stderr)
        for item in violations:
            print(f"  - {item}", file=sys.stderr)
        return 1
    print("Repository lint rules passed (6/6 checks).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
