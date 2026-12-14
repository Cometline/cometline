---
name: how
description: Trace how the code actually works before changing it. Use when the user asks how a path works, or a cstack playbook says to trace it.
disable-model-invocation: true
---

# How

1. Name the entry point: a handler, a component, or a command.
2. Read that file. Follow the call that produces the value in question. Do not search the whole repo first.
3. Stop at the line that returns the value. Quote the file and the line.
4. Do not change code in this skill. If a change is needed, name it and stop.
