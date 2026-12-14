---
name: tdd
description: Write the failing check first. Use when the user asks for a test-first change, or a cstack playbook says to lock behavior before editing.
disable-model-invocation: true
---

# TDD

1. Write the check that fails on the current code. Run it and keep the failure.
2. Change the smallest amount of code that makes that check pass.
3. Run the check again. Paste both results.
4. Do not add a second check until the first one passes.
