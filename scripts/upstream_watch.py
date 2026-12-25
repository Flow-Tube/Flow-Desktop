#!/usr/bin/env python3
"""Check watched upstream repositories for new commits and open/update GitHub review issues.

State is stored directly in each repository's review issue body via an HTML marker:
    <!-- upstream-watch repo=<owner/repo> base=<sha> head=<sha> -->

When a review issue is closed, the next run automatically uses its recorded `head` SHA as
the new baseline — requiring no extra secrets, PATs, or state commits.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass

MARKER_RE = re.compile(
    r"<!--\s*upstream-watch\s+repo=(?P<repo>\S+)\s+base=(?P<base>[0-9a-f]+)\s+head=(?P<head>[0-9a-f]+)\s*-->"
)


@dataclass(frozen=True)
class WatchTarget:
    repo: str
    branch: str
    initial_base: str
    notes: str


TARGETS: tuple[WatchTarget, ...] = (
    WatchTarget(
        repo="Enumave/FlowiOS",
        branch="main",
        initial_base="b9d96129",
        notes="Original iOS port repository; review iOS player, PiP, gesture, and script fixes.",
    ),
    WatchTarget(
        repo="Flow-Tube/Flow-Desktop",
        branch="main",
        initial_base="22644881",
        notes="Upstream Flow Desktop; review core playback, Innertube, sync, and feature updates (`large-ok` is pre-approved for full sync PRs).",
    ),
)


def api_request(
    method: str,
    path: str,
    token: str | None,
    payload: dict | None = None,
) -> dict | list:
    url = f"https://api.github.com{path}"
    headers = {
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "Flow-iOS-upstream-watch",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        detail = err.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"GitHub API {method} {path} failed ({err.code}): {detail}") from err


def issue_title(target: WatchTarget) -> str:
    return f"upstream: review changes in {target.repo}"


def list_review_issues(repo: str, token: str | None) -> list[dict]:
    issues: list[dict] = []
    for page in range(1, 6):
        query = urllib.parse.urlencode(
            {"state": "all", "labels": "enhancement", "per_page": 100, "page": page}
        )
        batch = api_request("GET", f"/repos/{repo}/issues?{query}", token)
        if not isinstance(batch, list) or not batch:
            break
        for item in batch:
            if "pull_request" not in item:
                issues.append(item)
        if len(batch) < 100:
            break
    return issues


def parse_marker(body: str | None) -> dict[str, str] | None:
    if not body:
        return None
    match = MARKER_RE.search(body)
    return match.groupdict() if match else None


def find_existing_state(
    issues: list[dict], target: WatchTarget
) -> tuple[dict | None, str, str | None]:
    """Return (open_issue_or_none, base_sha, recorded_head_sha_or_none)."""
    open_issue: dict | None = None
    open_marker: dict[str, str] | None = None
    latest_closed_head: str | None = None

    for issue in issues:
        marker = parse_marker(issue.get("body"))
        if not marker or marker["repo"] != target.repo:
            continue
        if issue.get("state") == "open" and open_issue is None:
            open_issue = issue
            open_marker = marker
        elif issue.get("state") == "closed" and latest_closed_head is None:
            latest_closed_head = marker["head"]

    if open_issue is not None and open_marker is not None:
        return open_issue, open_marker["base"], open_marker["head"]
    if latest_closed_head is not None:
        return None, latest_closed_head, None
    return None, target.initial_base, None


def format_issue_body(target: WatchTarget, base: str, head: str, compare: dict) -> str:
    commits = compare.get("commits", [])
    files = compare.get("files", [])
    ahead_by = compare.get("ahead_by", len(commits))
    short_base = base[:8]
    short_head = head[:8]
    compare_url = f"https://github.com/{target.repo}/compare/{short_base}...{short_head}"

    lines = [
        f"<!-- upstream-watch repo={target.repo} base={base} head={head} -->",
        "",
        "## Problem",
        "",
        f"`{target.repo}` (`{target.branch}`) has **{ahead_by}** new commit(s) since `{short_base}`.",
        f"{target.notes}",
        "",
        f"**Compare:** [{short_base}...{short_head}]({compare_url})",
        "",
        "## Commits",
        "",
    ]

    shown_commits = commits[-40:]
    if len(commits) > len(shown_commits):
        lines.append(f"_Showing the latest {len(shown_commits)} of {len(commits)} commits._")
        lines.append("")

    for commit in reversed(shown_commits):
        sha = commit["sha"][:8]
        url = commit["html_url"]
        info = commit["commit"]
        date = (info.get("author") or info.get("committer") or {}).get("date", "")[:10]
        msg = (info.get("message") or "").splitlines()[0].strip()
        lines.append(f"- [`{sha}`]({url}) ({date}) {msg}")

    if files:
        lines.extend(["", "## Changed files", ""])
        shown_files = files[:30]
        for f in shown_files:
            status = f.get("status", "modified")
            name = f.get("filename", "")
            changes = f"+{f.get('additions', 0)}/-{f.get('deletions', 0)}"
            lines.append(f"- `{name}` ({status}, {changes})")
        if len(files) > len(shown_files):
            lines.append(f"- _…and {len(files) - len(shown_files)} more files_")

    lines.extend(
        [
            "",
            "## Change",
            "",
            "- [ ] Review the commits above for fixes or features worth porting to Flow-iOS.",
            "- [ ] Port selected changes in focused PRs (or an upstream-sync PR with `large-ok`).",
            f"- [ ] Close this issue once reviewed — future daily checks will automatically start from `{short_head}`.",
        ]
    )
    return "\n".join(lines) + "\n"


def check_target(
    own_repo: str,
    issues: list[dict],
    target: WatchTarget,
    token: str | None,
    dry_run: bool,
) -> None:
    open_issue, base, recorded_head = find_existing_state(issues, target)
    compare = api_request(
        "GET", f"/repos/{target.repo}/compare/{base}...{target.branch}", token
    )
    assert isinstance(compare, dict)
    ahead_by = int(compare.get("ahead_by", 0))
    commits = compare.get("commits", [])
    if ahead_by <= 0 or not commits:
        print(f"{target.repo}: up to date at {base[:8]}")
        return

    head = commits[-1]["sha"]
    if open_issue is not None and recorded_head == head:
        print(f"{target.repo}: open issue #{open_issue['number']} already covers up to {head[:8]}")
        return

    body = format_issue_body(target, base, head, compare)
    title = issue_title(target)

    if dry_run:
        action = f"update #{open_issue['number']}" if open_issue else "create issue"
        print(f"[dry-run] {target.repo}: would {action} ({base[:8]}..{head[:8]}, {ahead_by} commits)")
        return

    if open_issue is not None:
        num = open_issue["number"]
        api_request("PATCH", f"/repos/{own_repo}/issues/{num}", token, {"body": body})
        print(f"{target.repo}: updated issue #{num} ({base[:8]}..{head[:8]}, {ahead_by} commits)")
    else:
        created = api_request(
            "POST",
            f"/repos/{own_repo}/issues",
            token,
            {"title": title, "body": body, "labels": ["enhancement"]},
        )
        assert isinstance(created, dict)
        print(
            f"{target.repo}: created issue #{created['number']} ({base[:8]}..{head[:8]}, {ahead_by} commits)"
        )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--repo",
        default=os.environ.get("GITHUB_REPOSITORY", "redshark-dev/Flow-iOS"),
        help="Target GitHub repository where review issues are managed",
    )
    parser.add_argument("--dry-run", action="store_true", help="Do not create or edit issues")
    args = parser.parse_args()

    token = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN")
    issues = list_review_issues(args.repo, token)
    for target in TARGETS:
        check_target(args.repo, issues, target, token, args.dry_run)
    return 0


if __name__ == "__main__":
    sys.exit(main())
