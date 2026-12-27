#!/usr/bin/env python3
"""Checks that a branch says whether users are told about it in "What's new".

    scripts/update_note.py [base]    base: origin/main unless given

A branch that changes the app needs one of:
  - a note: web/src/updates/<YYYY-MM-DD>-<what>.json, {"en": "...", "fil": "..."}
  - a line in a commit message, when users won't notice:
        No-update-note: <reason>
Every note is checked too. CI runs this on pull requests.
"""
import datetime
import json
import pathlib
import re
import subprocess
import sys

NOTES = "web/src/updates/"
APP = re.compile(r"web/(src|public)/|web/[^/]+\.html$|(internal|cmd)/")
NOT_APP = re.compile(r"_test\.go$|/testdata/|^internal/testdb/")
SKIP = re.compile(r"^No-update-note:[ \t]*(\S.*)$", re.MULTILINE)


def note_problem(path: pathlib.Path) -> str | None:
    name = re.fullmatch(r"(\d{4}-\d{2}-\d{2})-[a-z0-9-]+", path.stem)
    try:
        datetime.date.fromisoformat(name[1] if name else "")
    except ValueError:
        return "name it <YYYY-MM-DD>-<what>.json"
    try:
        note = json.loads(path.read_text(encoding="utf-8"))
    except ValueError as err:
        return f"not valid JSON: {err}"
    if not isinstance(note, dict) or set(note) != {"en", "fil"}:
        return 'it needs exactly "en" and "fil"'
    if not all(isinstance(text, str) and text.strip() for text in note.values()):
        return "both languages need a text"
    return None


def decision(changed: list[str], messages: str) -> str | None:
    """What the branch chose, or None if it changes the app without choosing."""
    notes = [f for f in changed if f.startswith(NOTES) and f.endswith(".json")]
    if notes:
        return "note: " + ", ".join(notes)
    if skip := SKIP.search(messages):
        return "no note: " + skip[1].strip()
    if any(APP.match(f) and not NOT_APP.search(f) for f in changed):
        return None
    return "no note needed: the app doesn't change"


def git(*args: str) -> str:
    return subprocess.run(["git", *args], check=True, capture_output=True, text=True).stdout


def main() -> int:
    root = pathlib.Path(__file__).resolve().parent.parent
    base = sys.argv[1] if len(sys.argv) > 1 else "origin/main"
    failed = False
    for path in sorted((root / NOTES).glob("*.json")):
        if problem := note_problem(path):
            print(f"{path.relative_to(root)}: {problem}", file=sys.stderr)
            failed = True
    # Deleted files don't count as a note, but do as a change to the app.
    diff = ["-C", str(root), "diff", "--no-renames", "--name-only", f"{base}...HEAD"]
    changed = git(*diff, "--diff-filter=d").split("\n")
    deleted = [f for f in git(*diff, "--diff-filter=D").split("\n") if not f.startswith(NOTES)]
    chosen = decision(changed + deleted, git("-C", str(root), "log", "--format=%B", f"{base}..HEAD"))
    if chosen:
        print(chosen)
    else:
        print(__doc__, file=sys.stderr)
        print("This branch changes the app and does neither.", file=sys.stderr)
        failed = True
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
