---
name: why
description: Ask why this exists before adding another layer. Use when a task proposes a new abstraction, wrapper, or flag.
disable-model-invocation: true
---

# Why

1. Name the existing function, file, or type that already does this job.
2. If one exists, use it. Do not add a wrapper around it.
3. If none exists, say what the new code would do that the current code cannot.
4. A new abstraction needs a second caller. One guessed future caller is not enough.
