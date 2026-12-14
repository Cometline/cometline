---
name: interrogate
description: Question the premise before accepting the task shape. Use when the user asks to interrogate a plan, or a request assumes a shape that may be wrong.
disable-model-invocation: true
---

# Interrogate

1. Restate the request in one sentence.
2. Name the assumption that sentence depends on.
3. Ask one question that would change the shape if the answer differs. Use `ask_user` when the user must pick.
4. Do not start the implementation until that question is answered.
