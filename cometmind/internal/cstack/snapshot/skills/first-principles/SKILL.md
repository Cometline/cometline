---
name: first-principles
description: Redesign a change as if the requirement had existed on day one. Use when the user says first principles, or when a new requirement is being patched onto an old shape.
disable-model-invocation: true
---

# First principles

Treat the new requirement as if it had been there from the start.

1. Write the requirement in one sentence. Write the current shape in one sentence.
2. Name the assumption the current shape depends on. Test that assumption before adding another patch that shares it.
3. Design the smallest shape that would have existed if this requirement had been foundational. Do not preserve a compatibility state that only exists because the requirement arrived late.
4. Delete the dead path before adding the new one.
5. If two designs both work, pick the one with fewer layers and less hidden state. Say which choice changed, and why.

Do not use this skill to widen the task. The day-one shape is the smallest one that meets the requirement, not a rewrite of the surrounding system.
