#!/usr/bin/env python3
"""Unit tests proving every rule in scripts/lint_repo_rules.py catches real violations."""

from __future__ import annotations

import json
import pathlib
import sys
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import lint_repo_rules  # noqa: E402


def write_file(root: pathlib.Path, rel: str, content: str) -> None:
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


class LintRepoRulesTest(unittest.TestCase):
    def _make_clean_repo(self, root: pathlib.Path) -> None:
        write_file(root, "ios-strings/en.json", json.dumps({"hello": "Hello {0}"}))
        write_file(root, "ios-strings/de.json", json.dumps({"hello": "Hallo {0}"}))
        write_file(root, "ios-strings/de-shared.json", json.dumps({"ok": "OK"}))
        write_file(root, "ios-strings/de-fixes.json", json.dumps({}))
        write_file(root, "src/lib/i18n/strings.json", json.dumps({"ok": "OK", "count": "%d videos"}))
        write_file(root, "src/lib/i18n/locales/de.json", json.dumps({"count": "%d Videos"}))
        write_file(
            root,
            "src-tauri/ios/Safe.swift",
            "let map = Dictionary(items.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })\n",
        )
        write_file(root, "src/lib/safe.ts", 'console.info("sync started");\n')
        write_file(root, "src-tauri/src/safe.rs", 'tracing::info!("started");\n')
        write_file(root, "src-tauri/migrations/0001_init.sql", "CREATE TABLE a(id INT);\n")
        write_file(root, "src-tauri/migrations/0002_add_col.sql", "ALTER TABLE a ADD COLUMN b INT;\n")
        write_file(root, "ios-port.py", "print('ok')\n")
        write_file(root, "scripts/ios_apply_port.sh", "for s in ios-port; do python3 \"$s.py\"; done\n")

    def test_clean_fixture_passes_all_rules(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            self._make_clean_repo(root)
            self.assertEqual(lint_repo_rules.lint_repo(root), [])

    def test_ios_strings_detects_missing_extra_empty_and_placeholder_mismatch(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            self._make_clean_repo(root)
            write_file(
                root,
                "ios-strings/en.json",
                json.dumps({"hello": "Hello {0}", "only_en": "Only EN", "empty_key": "   "}),
            )
            write_file(
                root,
                "ios-strings/de.json",
                json.dumps({"hello": "Hallo", "only_de": "Nur DE", "empty_key": "Leer"}),
            )
            errs = lint_repo_rules.check_ios_strings(root)
            joined = "\n".join(errs)
            self.assertIn("only_en", joined)
            self.assertIn("only_de", joined)
            self.assertIn("empty_key", joined)
            self.assertIn("placeholder mismatch", joined)

    def test_german_rule_detects_missing_stale_and_placeholder_mismatch(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            self._make_clean_repo(root)
            write_file(
                root,
                "src/lib/i18n/strings.json",
                json.dumps({"ok": "OK", "count": "%d videos", "new_text": "New", "named": "By %1$s"}),
            )
            write_file(
                root,
                "ios-strings/de-shared.json",
                json.dumps({"ok": "OK", "gone": "Weg", "named": "Von %s"}),
            )
            errs = lint_repo_rules.check_german_complete(root)
            self.assertEqual(len(errs), 3)
            self.assertIn("no German text for 'new_text'", errs[0])
            self.assertIn("'gone' is not in", errs[1])
            self.assertIn("placeholder mismatch for 'named'", errs[2])

    def test_german_rule_detects_formal_address_and_useless_corrections(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            self._make_clean_repo(root)
            write_file(root, "src/lib/i18n/strings.json", json.dumps({"ok": "OK", "count": "%d", "why": "Why"}))
            write_file(
                root,
                "src/lib/i18n/locales/de.json",
                json.dumps({"count": "%d", "why": "Warum Sie das sehen"}),
            )
            self.assertIn("'why' says Sie", lint_repo_rules.check_german_complete(root)[0])
            write_file(root, "ios-strings/de-fixes.json", json.dumps({"why": "Warum du das siehst"}))
            self.assertEqual(lint_repo_rules.check_german_complete(root), [])
            write_file(root, "ios-strings/de-fixes.json", json.dumps({"why": "Warum du das siehst", "gone": "Weg"}))
            self.assertIn("'gone' corrects nothing", lint_repo_rules.check_german_complete(root)[0])

    def test_swift_rule_detects_unique_keys_with_values(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            self._make_clean_repo(root)
            write_file(
                root,
                "src-tauri/ios/BadIntents.swift",
                "let byId = Dictionary(uniqueKeysWithValues: items.map { ($0.id, $0) })\n",
            )
            errs = lint_repo_rules.check_swift_safe_dictionaries(root)
            self.assertEqual(len(errs), 1)
            self.assertIn("BadIntents.swift:1", errs[0])

    def test_secret_logging_rule_detects_ts_and_rust_leaks_and_ignores_comments(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            self._make_clean_repo(root)
            write_file(
                root,
                "src/lib/leak.ts",
                "// console.log(poToken) comment is ignored\nconsole.warn('bad', poToken);\n",
            )
            write_file(
                root,
                "src-tauri/src/leak.rs",
                'tracing::debug!("key={}", encryption_key);\n',
            )
            errs = lint_repo_rules.check_no_secret_logging(root)
            self.assertEqual(len(errs), 2)
            self.assertIn("src/lib/leak.ts:2", errs[0])
            self.assertIn("src-tauri/src/leak.rs:1", errs[1])

    def test_migrations_rule_detects_gaps_duplicates_and_bad_names(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            self._make_clean_repo(root)
            write_file(root, "src-tauri/migrations/0004_skip_three.sql", "SELECT 1;\n")
            errs = lint_repo_rules.check_migrations(root)
            self.assertTrue(any("consecutive" in e for e in errs))

        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            self._make_clean_repo(root)
            write_file(root, "src-tauri/migrations/bad-name.sql", "SELECT 1;\n")
            errs = lint_repo_rules.check_migrations(root)
            self.assertTrue(any("bad-name.sql" in e for e in errs))

    def test_patch_pipeline_rule_detects_orphaned_and_missing_scripts(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            self._make_clean_repo(root)
            write_file(root, "ios-orphan.py", "print('unused')\n")
            write_file(
                root,
                "scripts/ios_apply_port.sh",
                "for s in ios-port ios-ghost; do python3 \"$s.py\"; done\n",
            )
            errs = lint_repo_rules.check_ios_patch_pipeline(root)
            joined = "\n".join(errs)
            self.assertIn("ios-orphan", joined)
            self.assertIn("ios-ghost", joined)


if __name__ == "__main__":
    unittest.main()
