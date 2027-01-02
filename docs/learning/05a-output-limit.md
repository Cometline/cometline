# Output limit

Read this after [05-cometmind-runtime.md](./05-cometmind-runtime.md).

## The problem

The **output limit** controls how much text a model can generate in one step. Models count text in small units called tokens. In English, one token is roughly four characters.

If the limit is too low, the model may stop halfway through its reasoning, a tool call, or the final answer. The old hidden default of 4096 tokens often caused this problem.

A higher limit has a cost, too. The prompt and reply share the model's **context window**. The more space the app reserves for the reply, the less conversation history it can include in the prompt.

## The rule we use

CometMind chooses the limit automatically.

Each step uses the **current model** rather than the default. If you switch models during a chat, the new model's limit applies from the next step.

The formula is in `cometmind/internal/agent/contextwindow.go`:

```text
step limit = min(this model's output limit, 32,000)
```

With `min`, a model that supports fewer than 32,000 output tokens keeps its own limit. CometMind uses 32,000 if the model supports more or its limit is unknown.

| Model output limit | Step limit |
| --- | --- |
| 8,000 | 8,000 |
| 32,000 | 32,000 |
| 128,000 | 32,000 |
| unknown | 32,000 |

OpenCode uses the same 32,000-token ceiling (`OUTPUT_TOKEN_MAX`). That usually leaves enough room for reasoning and one tool call without reserving space for a 128,000-token reply.

## What the settings file does not do

`cometmind.maxTokens` may still appear in `~/.cometmind/cometline-settings.json`. The agent does **not** use that number as the step limit. The Settings screen no longer shows a "Max output tokens" field.

Keep the limit tied to the model for each step rather than adding a slider to Settings.

## Thinking is not a second wallet

The **Thinking** block in the chat shows when the model is working through its private reasoning.

On most current models, reasoning and the answer count toward the same step limit. The more tokens the model spends thinking, the fewer it has left for the answer.

- Claude 4.5 and older models accept `thinking.budget_tokens`, but CometMind does not send it. These models are rarely used now.
- Claude 4.6, Claude 4.7, and Claude 5 (including Opus 5 and Opus 5.5) reject `budget_tokens`. Instead, **effort** (`low`, `medium`, `high`, …) guides how much reasoning the model does without setting a token count. The step limit still applies.
- OpenAI and xAI have no separate field for thinking tokens. Reasoning counts toward the same 32,000-token cap.

If the model spends the entire step on reasoning, the step ends with the finish reason `max_tokens`. CometMind can ask the model to continue for up to 8 extra steps, but only while the turn stays below `MaxSteps` (default 500). It can retry an incomplete tool call up to 4 times. CometMind uses these extra steps for recovery, not as part of a normal turn.

## Context reserve

Before a step, CometMind reserves space for the reply. The reserve is the larger of:

- the step limit, and
- 20,000 tokens

The prompt can use whatever space remains. If it does not fit, the runtime **compacts** the conversation by replacing older messages in the prompt with a short summary. Memory compaction runs separately.

Code: `EffectiveMaxTokens` and `ComputeReserveAndAvailable` in `contextwindow.go`.

## What the chat UI does

If the model continues the same line of reasoning across several steps, the UI combines consecutive reasoning entries into one Thinking block. You see one Thinking button instead of a stack of buttons.

Code: `coalesceReasoningEntries` in `cometline/src/lib/conversation/thinking-attribution.ts`.

## Exercise

1. Open `contextwindow.go` and find `OutputTokenMax`. What number is it?
2. A model lists an output limit of 8,192. What step limit does `EffectiveMaxTokens` return?
3. A model lists 128,000. What step limit does it return?
4. Why do we not send `budget_tokens` to `claude-opus-5`?
