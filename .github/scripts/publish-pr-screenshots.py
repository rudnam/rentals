#!/usr/bin/env python3
"""Publish Playwright or Roborazzi screenshots as GitHub Pull Request Artifacts.

Splits artifacts automatically at 50 attachments per publish call (the
gh-pr-artifact --attach limit) and stages files into a temporary directory so
Markdown image paths match --attach arguments verbatim.
"""

from __future__ import annotations

import argparse
import os
import re
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path

MAX_ATTACHMENTS = 50


@dataclass(frozen=True)
class Chunk:
    """One PR artifact payload bounded by MAX_ATTACHMENTS."""

    markdown: str
    files: list[tuple[Path, str]]  # (source_path, flat_filename)


def natural_key(text: str) -> list[int | str]:
    """Sort key that compares embedded numbers numerically."""
    return [int(part) if part.isdigit() else part.lower() for part in re.split(r"(\d+)", text)]


def slugify(text: str) -> str:
    """Return a filesystem-safe prefix for flat staged filenames."""
    return re.sub(r"[^A-Za-z0-9._-]+", "-", text).strip("-") or "root"


def build_web_chunks(root: Path, title: str, sha: str) -> list[Chunk]:
    """Pair phone-* and desktop-* Playwright PNGs into <=50-file chunks."""
    if not root.exists():
        return []

    pngs = sorted(root.rglob("*.png"), key=lambda p: natural_key(str(p.relative_to(root))))
    if not pngs:
        return []

    pairs: dict[str, dict[str, Path]] = {}
    failures: list[Path] = []
    for path in pngs:
        name = path.name
        if name.startswith("phone-") and name.endswith(".png"):
            label = name[len("phone-") : -len(".png")]
            pairs.setdefault(label, {})["phone"] = path
        elif name.startswith("desktop-") and name.endswith(".png"):
            label = name[len("desktop-") : -len(".png")]
            pairs.setdefault(label, {})["desktop"] = path
        else:
            failures.append(path)

    labels = sorted(pairs.keys(), key=natural_key)

    # Represent each unit to pack as (kind, data, attachment_count).
    units: list[tuple[str, object, list[tuple[Path, str]]]] = []
    for idx, fpath in enumerate(failures):
        flat = f"failure-{idx}-{fpath.name}"
        units.append(("failure", fpath, [(fpath, flat)]))

    for label in labels:
        entry = pairs[label]
        files: list[tuple[Path, str]] = []
        if "phone" in entry:
            files.append((entry["phone"], f"phone-{label}.png"))
        if "desktop" in entry:
            files.append((entry["desktop"], f"desktop-{label}.png"))
        units.append(("pair", (label, entry), files))

    # Pack units into chunks of at most MAX_ATTACHMENTS files.
    packed: list[list[tuple[str, object, list[tuple[Path, str]]]]] = []
    current: list[tuple[str, object, list[tuple[Path, str]]]] = []
    count = 0
    for unit in units:
        n_files = len(unit[2])
        if current and count + n_files > MAX_ATTACHMENTS:
            packed.append(current)
            current = []
            count = 0
        current.append(unit)
        count += n_files
    if current:
        packed.append(current)

    total_chunks = len(packed)
    short_sha = sha[:7] if sha else "unknown"
    chunks: list[Chunk] = []

    for idx, group in enumerate(packed, start=1):
        heading = f"# {title}" if total_chunks == 1 else f"# {title} (part {idx} of {total_chunks})"
        chunk_files: list[tuple[Path, str]] = []
        for _, _, ufiles in group:
            chunk_files.extend(ufiles)

        failure_items = [u for u in group if u[0] == "failure"]
        pair_items = [u for u in group if u[0] == "pair"]

        lines = [
            heading,
            "",
            f"Commit `{short_sha}` · {len(chunk_files)} screenshot(s)",
            "",
        ]

        if failure_items:
            lines.extend(["## Failure screenshots", ""])
            for _, fpath, ufiles in failure_items:
                flat = ufiles[0][1]
                rel = fpath.relative_to(root)
                lines.append(f"### `{rel}`")
                lines.append("")
                lines.append(f"![{rel}](./{flat})")
                lines.append("")

        if pair_items:
            lines.extend([
                "| Screen | Phone (390px) | Desktop (1280px) |",
                "| --- | --- | --- |",
            ])
            for _, data, ufiles in pair_items:
                label, entry = data  # type: ignore[misc]
                flat_map = {src: flat for src, flat in ufiles}
                phone_cell = (
                    f"![phone {label}](./{flat_map[entry['phone']]})"
                    if "phone" in entry
                    else "—"
                )
                desktop_cell = (
                    f"![desktop {label}](./{flat_map[entry['desktop']]})"
                    if "desktop" in entry
                    else "—"
                )
                lines.append(f"| `{label}` | {phone_cell} | {desktop_cell} |")
            lines.append("")

        chunks.append(Chunk(markdown="\n".join(lines), files=chunk_files))

    return chunks


def build_android_chunks(root: Path, title: str, sha: str) -> list[Chunk]:
    """Group Roborazzi PNGs by Android module into <=50-file chunks."""
    if not root.exists():
        return []

    by_module: dict[str, list[Path]] = {}
    for robo_dir in sorted(root.rglob("build/outputs/roborazzi")):
        if not robo_dir.is_dir():
            continue
        module_rel = robo_dir.parents[2].relative_to(root)
        module_name = str(module_rel) if str(module_rel) != "." else "root"
        pngs = sorted(robo_dir.rglob("*.png"), key=lambda p: natural_key(p.name))
        if pngs:
            by_module.setdefault(module_name, []).extend(pngs)

    if not by_module:
        return []

    # Flatten into (module_name, path, flat_name) items so even a huge module splits cleanly.
    items: list[tuple[str, Path, str]] = []
    seen_flat: set[str] = set()
    for module_name in sorted(by_module.keys(), key=natural_key):
        mod_slug = slugify(module_name)
        for path in by_module[module_name]:
            flat = f"{mod_slug}__{path.name}"
            if flat in seen_flat:
                flat = f"{mod_slug}__{len(seen_flat)}_{path.name}"
            seen_flat.add(flat)
            items.append((module_name, path, flat))

    packed: list[list[tuple[str, Path, str]]] = [
        items[i : i + MAX_ATTACHMENTS] for i in range(0, len(items), MAX_ATTACHMENTS)
    ]

    total_chunks = len(packed)
    short_sha = sha[:7] if sha else "unknown"
    chunks: list[Chunk] = []

    for idx, group in enumerate(packed, start=1):
        heading = f"# {title}" if total_chunks == 1 else f"# {title} (part {idx} of {total_chunks})"
        lines = [
            heading,
            "",
            f"Commit `{short_sha}` · {len(group)} screenshot(s)",
            "",
        ]

        grouped_modules: dict[str, list[tuple[Path, str]]] = {}
        for module_name, path, flat in group:
            grouped_modules.setdefault(module_name, []).append((path, flat))

        for module_name, mod_files in grouped_modules.items():
            lines.extend([f"## `{module_name}`", ""])
            cols = 3
            lines.append("| " + " | ".join([""] * cols) + " |")
            lines.append("| " + " | ".join(["---"] * cols) + " |")
            for row_start in range(0, len(mod_files), cols):
                row = mod_files[row_start : row_start + cols]
                cells = [f"![{p.stem}](./{flat})<br>`{p.name}`" for p, flat in row]
                while len(cells) < cols:
                    cells.append("")
                lines.append("| " + " | ".join(cells) + " |")
            lines.append("")

        chunk_files = [(path, flat) for _, path, flat in group]
        chunks.append(Chunk(markdown="\n".join(lines), files=chunk_files))

    return chunks


def stage_and_publish(
    chunk: Chunk,
    artifact_name: str,
    pr: str | None,
    sha: str | None,
    repo: str | None,
    dry_run: bool,
) -> None:
    """Stage chunk files into a temp dir and invoke gh pr-artifact publish."""
    with tempfile.TemporaryDirectory(prefix="pr-artifact-") as tmp:
        tmp_path = Path(tmp)
        report_path = tmp_path / "report.md"
        report_path.write_text(chunk.markdown, encoding="utf-8")

        attach_args: list[str] = []
        for src, flat in chunk.files:
            dst = tmp_path / flat
            try:
                os.link(src, dst)
            except OSError:
                shutil.copy2(src, dst)
            attach_args.extend(["--attach", f"./{flat}" if repo else str(dst)])

        cmd = [
            "gh",
            "pr-artifact",
            "publish",
            pr or "<PR>",
            "--name",
            artifact_name,
            "--body-file",
            "report.md" if repo else str(report_path),
        ]
        if repo:
            cmd.extend(["--repo", repo])
        if sha:
            cmd.extend(["--commit", sha])
        cmd.extend(attach_args)

        if dry_run:
            print(f"=== DRY RUN: {artifact_name} ({len(chunk.files)} attachments) ===")
            print("CMD:", " ".join(cmd[:10]), f"... ({len(chunk.files)} --attach flags)")
            print(chunk.markdown)
            return

        result = subprocess.run(
            cmd,
            cwd=tmp_path if repo else None,
            capture_output=True,
            text=True,
        )
        if result.stdout:
            print(result.stdout, end="")
        if result.stderr:
            print(result.stderr, file=sys.stderr, end="")
        if result.returncode != 0:
            raise RuntimeError(
                f"gh pr-artifact publish failed for {artifact_name} (exit {result.returncode})"
            )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pr", help="Pull request number or URL")
    parser.add_argument("--sha", help="Commit SHA to associate with the artifact")
    parser.add_argument(
        "--repo",
        default=os.environ.get("GITHUB_REPOSITORY"),
        help="Target repository in OWNER/REPO format (defaults to GITHUB_REPOSITORY)",
    )
    parser.add_argument("--name", required=True, help="Base artifact name")
    parser.add_argument("--title", required=True, help="Markdown document heading")
    parser.add_argument("--mode", choices=("web", "android"), required=True)
    parser.add_argument("--root", type=Path, required=True, help="Screenshot root directory")
    parser.add_argument("--dry-run", action="store_true", help="Print output without calling gh")
    args = parser.parse_args()

    if not args.dry_run and not args.pr:
        parser.error("--pr is required unless --dry-run is set")

    if args.mode == "web":
        chunks = build_web_chunks(args.root, args.title, args.sha or "")
    else:
        chunks = build_android_chunks(args.root, args.title, args.sha or "")

    if not chunks:
        print(f"No screenshots found under {args.root} ({args.mode}); skipping {args.name}.")
        return 0

    for idx, chunk in enumerate(chunks, start=1):
        chunk_name = args.name if idx == 1 else f"{args.name}-{idx}"
        stage_and_publish(chunk, chunk_name, args.pr, args.sha, args.repo, args.dry_run)

    return 0


if __name__ == "__main__":
    sys.exit(main())
