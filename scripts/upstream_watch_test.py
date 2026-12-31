#!/usr/bin/env python3
"""Unit tests for scripts/upstream_watch.py."""

from __future__ import annotations

import pathlib
import sys
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import upstream_watch  # noqa: E402


TARGET = upstream_watch.WatchTarget(
    repo="Flow-Tube/Flow-Desktop",
    branch="main",
    initial_base="22644881",
    notes="Upstream notes",
)


class UpstreamWatchTest(unittest.TestCase):
    def test_parse_marker(self) -> None:
        self.assertIsNone(upstream_watch.parse_marker(None))
        self.assertIsNone(upstream_watch.parse_marker("no marker here"))
        self.assertIsNone(
            upstream_watch.parse_marker("<!-- upstream-watch repo=a/b base=nothex head=1234 -->")
        )
        parsed = upstream_watch.parse_marker(
            "prefix\n<!--   upstream-watch repo=Flow-Tube/Flow-Desktop base=22644881 head=abcdef0123  -->\nsuffix"
        )
        self.assertEqual(
            parsed,
            {"repo": "Flow-Tube/Flow-Desktop", "base": "22644881", "head": "abcdef0123"},
        )

    def test_find_existing_state_precedence(self) -> None:
        # Falls back to initial_base when no matching issue exists.
        other_repo = [
            {
                "number": 1,
                "state": "closed",
                "body": "<!-- upstream-watch repo=Enumave/FlowiOS base=aaa111 head=bbb222 -->",
            }
        ]
        self.assertEqual(upstream_watch.find_existing_state(other_repo, TARGET), (None, "22644881", None))

        # Uses newest closed issue's head as next baseline when no open issue exists.
        closed_issues = [
            {
                "number": 20,
                "state": "closed",
                "body": "<!-- upstream-watch repo=Flow-Tube/Flow-Desktop base=11111111 head=cccccccc -->",
            },
            {
                "number": 10,
                "state": "closed",
                "body": "<!-- upstream-watch repo=Flow-Tube/Flow-Desktop base=00000000 head=11111111 -->",
            },
        ]
        self.assertEqual(
            upstream_watch.find_existing_state(closed_issues, TARGET),
            (None, "cccccccc", None),
        )

        # Open issue takes precedence over closed issues.
        open_and_closed = [
            closed_issues[0],
            {
                "number": 25,
                "state": "open",
                "body": "<!-- upstream-watch repo=Flow-Tube/Flow-Desktop base=cccccccc head=dddddddd -->",
            },
        ]
        issue, base, head = upstream_watch.find_existing_state(open_and_closed, TARGET)
        self.assertEqual(issue["number"], 25)
        self.assertEqual((base, head), ("cccccccc", "dddddddd"))

    def test_format_issue_body_truncates_commits_and_files(self) -> None:
        commits = [
            {
                "sha": f"{i:040x}",
                "html_url": f"https://github.com/Flow-Tube/Flow-Desktop/commit/{i:040x}",
                "commit": {"author": {"date": "2026-12-30T12:00:00Z"}, "message": f"Commit {i}\n\nDetails"},
            }
            for i in range(45)
        ]
        files = [
            {"filename": f"src/file_{i}.ts", "status": "modified", "additions": i, "deletions": 1}
            for i in range(35)
        ]
        body = upstream_watch.format_issue_body(
            TARGET,
            "11111111aaaa",
            "22222222bbbb",
            {"ahead_by": 45, "commits": commits, "files": files},
        )
        self.assertIn("<!-- upstream-watch repo=Flow-Tube/Flow-Desktop base=11111111aaaa head=22222222bbbb -->", body)
        self.assertIn("_Showing the latest 40 of 45 commits._", body)
        self.assertIn("_…and 5 more files_", body)
        self.assertNotIn("Details", body)

    def test_check_target_creates_updates_and_skips(self) -> None:
        compare_new = {
            "ahead_by": 1,
            "commits": [
                {
                    "sha": "abcdef0123456789",
                    "html_url": "https://example.com/c/1",
                    "commit": {"author": {"date": "2026-12-30T00:00:00Z"}, "message": "Fix bug"},
                }
            ],
            "files": [],
        }

        # 1. Up to date -> no POST/PATCH.
        with mock.patch.object(upstream_watch, "api_request", return_value={"ahead_by": 0, "commits": []}) as req:
            upstream_watch.check_target("redshark-dev/Flow-iOS", [], TARGET, "tok", dry_run=False)
            self.assertEqual(req.call_count, 1)

        # 2. Dry-run with new commits -> compare GET only, no mutation.
        with mock.patch.object(upstream_watch, "api_request", return_value=compare_new) as req:
            upstream_watch.check_target("redshark-dev/Flow-iOS", [], TARGET, "tok", dry_run=True)
            self.assertEqual(req.call_count, 1)

        # 3. Creates new issue when none open.
        with mock.patch.object(
            upstream_watch, "api_request", side_effect=[compare_new, {"number": 99}]
        ) as req:
            upstream_watch.check_target("redshark-dev/Flow-iOS", [], TARGET, "tok", dry_run=False)
            self.assertEqual(req.call_count, 2)
            self.assertEqual(req.call_args_list[1].args[:2], ("POST", "/repos/redshark-dev/Flow-iOS/issues"))

        # 4. Skips PATCH when open issue already records the same head.
        same_open = [
            {
                "number": 99,
                "state": "open",
                "body": "<!-- upstream-watch repo=Flow-Tube/Flow-Desktop base=22644881 head=abcdef0123456789 -->",
            }
        ]
        with mock.patch.object(upstream_watch, "api_request", return_value=compare_new) as req:
            upstream_watch.check_target("redshark-dev/Flow-iOS", same_open, TARGET, "tok", dry_run=False)
            self.assertEqual(req.call_count, 1)

        # 5. PATCHes open issue when head advances.
        stale_open = [
            {
                "number": 99,
                "state": "open",
                "body": "<!-- upstream-watch repo=Flow-Tube/Flow-Desktop base=22644881 head=0000000000000000 -->",
            }
        ]
        with mock.patch.object(upstream_watch, "api_request", side_effect=[compare_new, {}]) as req:
            upstream_watch.check_target("redshark-dev/Flow-iOS", stale_open, TARGET, "tok", dry_run=False)
            self.assertEqual(req.call_count, 2)
            self.assertEqual(req.call_args_list[1].args[:2], ("PATCH", "/repos/redshark-dev/Flow-iOS/issues/99"))


if __name__ == "__main__":
    unittest.main()
