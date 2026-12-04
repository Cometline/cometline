#!/usr/bin/env python3
"""Regenerate inventory.json byte sizes from git baseline and working tree."""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

BASELINE = "d616ce2859ac9704913c47b0c7b1ee1e18a72350"
ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent / "inventory.json"

# Static classification metadata (claims are audit judgments, not auto-derived).
META: dict[str, dict] = {
    "AGENTS.md": {
        "audience": "coding_agent",
        "summary": "Judgment-only agent root; mechanical rules in CI/repoinvariants",
        "claims": [
            {"topic": "CI / make check gate", "class": "mechanically_enforced", "enforcement": "Makefile, .github/workflows/ci.yml"},
            {"topic": "repo layout + modules", "class": "judgment"},
            {"topic": "product SOUL + builtin skills", "class": "judgment"},
            {"topic": "conventional commits + workflow", "class": "judgment"},
            {
                "topic": "GitNexus MCP usage",
                "class": "restates_code",
                "note": "Tool-operation prose removed from committed AGENTS.md; not ablation-deleted",
            },
        ],
    },
    "CLAUDE.md": {
        "audience": "coding_agent",
        "symlink_to": "AGENTS.md",
        "summary": "Symlink to AGENTS.md (shared body with Claude Code)",
        "claims": [{"topic": "shared with AGENTS.md", "class": "restates_code"}],
    },
    "ARCHITECTURE_GUIDE.md": {
        "audience": "human_onboarding",
        "summary": "Human architecture tour; banner marks non-agent-default",
        "claims": [{"topic": "system maps and flows", "class": "restates_code"}],
    },
    "docs/CONVENTIONS.md": {
        "audience": "human_onboarding",
        "summary": "Short human conventions; overlaps depguard/tests",
        "claims": [
            {"topic": "depguard boundaries", "class": "mechanically_enforced", "enforcement": "cometmind/.golangci.yml"},
            {"topic": "hand routes pointer", "class": "mechanically_enforced", "enforcement": "repoinvariants TestHandRegisteredRoutesStableSet"},
            {"topic": "error/style taste", "class": "judgment"},
        ],
    },
    "cometline/SOUL.md": {
        "audience": "product_runtime",
        "summary": "Default end-user persona (Minako); loaded at chat runtime",
        "claims": [{"topic": "persona and tone", "class": "judgment"}],
    },
    "cometline/SOUL_MAN.md": {
        "audience": "product_runtime",
        "summary": "Alternate persona variant for product runtime",
        "claims": [{"topic": "persona variant", "class": "judgment"}],
    },
    "cometmind/internal/skills/builtin/query-wiki/SKILL.md": {
        "audience": "product_runtime",
        "summary": "Product skill: wiki query workflow for main agent",
        "claims": [{"topic": "when to query wiki", "class": "judgment"}],
    },
    "cometmind/internal/skills/builtin/setup-cometline/SKILL.md": {
        "audience": "product_runtime",
        "summary": "Product skill: settings/delegation/gateway setup",
        "claims": [
            {"topic": "settings tool paths", "class": "restates_code", "enforcement": "openapi + settings tools"},
            {"topic": "UX workflow ordering", "class": "judgment"},
        ],
    },
    "cometmind/internal/skills/builtin/llm-wiki/SKILL.md": {
        "audience": "product_runtime",
        "summary": "Product skill: LLM wiki maintenance",
        "claims": [{"topic": "wiki authoring workflow", "class": "judgment"}],
    },
}


def git_size(path: str) -> int | None:
    try:
        data = subprocess.check_output(
            ["git", "show", f"{BASELINE}:{path}"],
            cwd=ROOT,
            stderr=subprocess.DEVNULL,
        )
        return len(data)
    except subprocess.CalledProcessError:
        return None


def disk_size(path: Path) -> int | None:
    if path.is_symlink():
        target = path.resolve()
        if target.is_file():
            return target.stat().st_size
        return None
    if path.is_file():
        return path.stat().st_size
    return None


def agents_core_bytes(text: str) -> int:
    marker = "<!-- gitnexus:start -->"
    if marker in text:
        text = text[: text.index(marker)]
    return len(text.strip().encode())


def list_markdown_files() -> list[str]:
    paths: set[str] = set()
    for p in ROOT.rglob("*.md"):
        if "node_modules" in p.parts or ".git" in p.parts:
            continue
        paths.add(p.relative_to(ROOT).as_posix())
    for p in ROOT.rglob("SKILL.md"):
        if "node_modules" in p.parts:
            continue
        paths.add(p.relative_to(ROOT).as_posix())
    return sorted(paths)


def default_meta(rel: str) -> dict:
    if rel.startswith("docs/learning/"):
        return {
            "audience": "human_onboarding",
            "summary": "Human learning series (not default agent context)",
            "claims": [{"topic": "tutorial content", "class": "restates_code"}],
        }
    if rel.endswith("README.md"):
        return {
            "audience": "human_onboarding",
            "summary": "Module or repo overview for humans",
            "claims": [{"topic": "install/overview", "class": "restates_code"}],
        }
    if rel.startswith("cometline/docs/"):
        return {
            "audience": "human_onboarding",
            "summary": "Frontend/desktop human patterns",
            "claims": [{"topic": "UI conventions", "class": "judgment"}],
        }
    if rel.startswith("docs/"):
        return {
            "audience": "human_onboarding",
            "summary": "Contributor documentation",
            "claims": [{"topic": "design/docs", "class": "judgment"}],
        }
    if rel == "cometline/STYLING.md":
        return {
            "audience": "human_onboarding",
            "claims": [
                {"topic": "design tokens", "class": "judgment"},
                {"topic": "no raw hex", "class": "mechanically_enforced", "enforcement": "cometline/scripts/lint-colors.mjs"},
            ],
        }
    if rel.startswith("audit/"):
        return {
            "audience": "human_onboarding",
            "summary": "Audit artifacts (machine/human report, not agent instructions)",
            "claims": [{"topic": "audit record", "class": "judgment"}],
        }
    return {
        "audience": "human_onboarding",
        "summary": "Unclassified markdown",
        "claims": [{"topic": "content", "class": "judgment"}],
    }


def main() -> int:
    files = []
    for rel in list_markdown_files():
        path = ROOT / rel
        before = git_size(rel)
        after = disk_size(path)
        entry: dict = {"path": rel, "bytes_before": before, "bytes_after": after}
        meta = {**default_meta(rel), **META.get(rel, {})}
        entry.update(meta)
        if rel == "AGENTS.md" and path.is_file():
            entry["bytes_after_core_excluding_gitnexus"] = agents_core_bytes(
                path.read_text(encoding="utf-8")
            )
        files.append(entry)

    doc = {
        "baseline_ref": BASELINE,
        "generated_at": subprocess.check_output(
            ["date", "-I"], text=True, cwd=ROOT
        ).strip(),
        "audience_legend": {
            "coding_agent": "May appear in Cursor/Claude always-on context",
            "human_onboarding": "Contributor docs; not required in agent prompt",
            "product_runtime": "Loaded by Cometline/CometMind for end users at runtime",
        },
        "claim_classes": {
            "restates_code": "Duplicate of source or types; prose removed or marked human-only",
            "mechanically_enforced": "Converted to test, lint, or make target",
            "judgment": "Kept concise in AGENTS.md or left in product/human docs",
        },
        "files": files,
    }
    OUT.write_text(json.dumps(doc, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {OUT} ({len(files)} files)")
    return 0


if __name__ == "__main__":
    sys.exit(main())