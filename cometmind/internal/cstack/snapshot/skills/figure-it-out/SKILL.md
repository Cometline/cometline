---
name: figure-it-out
description: Design a short playbook when no named playbook fits. Use when the user says figure it out, or cstack finds no matching playbook for a multi-step task.
disable-model-invocation: true
---

# Figure it out

1. Write the done condition as a check that can fail.
2. Split the work into steps that can land on their own. Put the riskiest unknown first.
3. Copy those steps into `update_todos` before editing.
4. Run one step, check it, then start the next. Revert a step that does not move the check.
