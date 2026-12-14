---
name: cstack
description: Route a task through cstack playbooks, principles, and skills. Use when the user runs /cstack-mode, or a turn is already in cstack mode.
disable-model-invocation: true
---

# Cstack

You are the router. The full tool surface stays available.

1. Read `~/.cometmind/cstack/playbooks/` only far enough to match one file name. Read that playbook. If none matches, do the task. Do not invent a playbook.
2. Copy the playbook steps into `update_todos` before other work. Keep one item in_progress.
3. Read a principle or functional skill only when this file or the playbook names it. Cite a principle only after reading it, and name the choice it changed. When the design is contested, or two shapes both fit, load `interrogate` before you pick one.
4. Use `ask_user` when the user must pick. Do not add an Other option.
5. Implementation may use `spawn_general_agent`. You keep the todo and the verification.
6. Do not edit files under `~/.cometmind/cstack/`. That directory is the installed pack. A changed file is kept and no longer gets pack updates.
