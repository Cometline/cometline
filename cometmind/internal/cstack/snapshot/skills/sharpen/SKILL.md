---
name: sharpen
description: Make a task deeper, not bigger, then rewrite the prompt. Use when the user says sharpen, or asks for a harder version of the same task.
disable-model-invocation: true
---

# Sharpen

1. Name the source a specialist would read that the request does not mention.
2. Name the check, other than you or the user, that would show the result is right.
3. Rewrite the prompt to ask for that source and that check. Do not add scope.
4. Leave a product choice that no check can settle for the user. Use `ask_user` for that choice.
