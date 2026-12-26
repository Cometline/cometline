# Async persona handoff

Status: draft. Not implemented.

## Requirement

`handoff_space` returns when the other persona has accepted the question. It does not wait for the reply. The existing Messaged card stays.

## Current shape

`handoff_space` is a blocking call. `App.handoff` writes the question into the target chat, holds that session's run lock, runs the turn, and returns `session_id` plus `reply`. The caller's tool batch waits. A target that is already running, and is not on this dialogue chain, returns `session_busy`. One dialogue allows 6 hops.

The desktop card does not render `reply`. `parseHandoffReply` reads `to_persona_id`, `session_id`, and `reply` only to decide that the tool result is a handoff. `HandoffReplyCard` shows "Messaged" and the persona chip. The chip calls `switchSpace(personaId, sessionId)`.

`spawn_general_agent` already returns before its child finishes. That path is not this one. A persona handoff is a message in another persona's chat. A subagent is a restricted child of the caller's session.

## Assumption that does not hold

Today's handoff assumes the caller needs `reply` before the next action, because the tool cannot return until the target turn ends. The card never shows that reply. The user opens the other chat. If handoff had been built for the card that exists, the tool would return at accept time.

## Shape

One handoff. No `wait` flag. No second tool.

`handoff_space` writes the question, starts or queues the target turn, and returns:

- `session_id`
- `status: pending`

It does not return `reply`. The caller's turn continues. The Messaged card renders from that result, so it appears when the message is sent, not when the other persona finishes.

Jobs stay user-confirmed work. Subagents stay children of one session. A persona handoff stays a message in the target chat. The transcript is not copied.

### What crosses the boundary

The tool layer does not run the other persona. It calls `spaces.HandoffFunc`. The server owns the target session, the run lock, and the reply text.

| Direction | Value | Owner |
| --- | --- | --- |
| Caller to server | `to_persona_id`, `text`, optional `target_session_id`, `file_ids` | Tool validates. Server accepts. |
| Server to caller, at accept | `session_id`, `status: pending` | Server, before the target turn ends |
| Server to caller, when the target finishes | `session_id`, `status`, `reply` | Server writes it into the caller's session |

`reply` is the target's final visible assistant text. It is for the caller's later step. It is not a second card and not the transcript.

## Delivery

1. Resolve the target as today: `target_session_id` if set, otherwise a new chat in that persona. Do not use a chat the caller did not name.
2. Append the question with the existing handoff prefix.
3. Grant `file_ids` with the existing media grant.
4. If the target run lock is free, start the turn on a context that is not the caller's turn context.
5. If the target is already running, leave the appended question behind that run. Do not return `session_busy`.
6. Return `pending`. Count the hop on the dialogue. Over 6 hops returns `handoff_limit` and does not start work.

The caller can hand off to several personas in one turn. Each call returns when that handoff is accepted. The caller's tool loop still runs one call at a time. The target runs overlap.

### When the result comes back

A finished target always starts caller work. The server does not wait for the user's next message.

The server writes one handoff result into the caller's session when the target turn ends. Status is `completed`, `failed`, or `cancelled`. A completed result includes `reply`. A failed or cancelled result includes the error text and no invented reply.

If the caller's turn is still open, the runner injects unread handoff results through `continueForFollowUp`. That is another reason to take one more step. Do not add a second nudge type. The model accepts or continues. The user does not get a second Messaged card.

If the caller's turn has already finished, the server starts one new run on that same session. The run uses `runs.Start` and `agent.RunHostedTurn`, the same pair a user message uses in `handlePostMessage`. The result message is the turn input. The user does not send it. The run streams on the session event bus, so an open window sees it.

One caller session has one run. Several results that arrive while that follow-up run is open are injected into it. They do not start a second run. A result that arrives after the follow-up run has finished starts another run. Each result is accepted once.

This follow-up is not an autonomy job and not an inbox worker session. It stays on the caller's chat. The persona, model, and workspace stay the ones already stored on that session.

Cancelling the caller's original run cancels handoffs that run started. A queued question that has not started is marked cancelled and is not run later. Cancelling the follow-up run stops that acceptance turn. It does not cancel a target that already finished.

Restart loses an in-flight handoff run that was only in memory. The question remains in the target chat. The caller gets one failed result: the run did not finish. This change does not resume it.

## UI

Keep `HandoffReplyCard`. Keep the label "Messaged", the persona chip, and `switchSpace(personaId, sessionId)`.

`parseHandoffReply` accepts `session_id` and `status: pending`. It no longer requires `reply`. A pending tool row still does not render the card. An error still does not render the card.

Do not add a reply preview, a spinner, or a second result card. Completion is visible in the target chat, which the chip already opens.

## Prompt

The tool description says the call returns when the other persona has the question, not when they have answered. The caller does not poll. A later run will bring the result back. The caller does not treat the handoff as accepted work until that run has seen the result.

The system prompt already says to answer the user with the persona name and the chat title, not ids. That stays.

## Remove

Delete the blocking return path in the same change. `HandoffFunc` no longer returns `reply`. `session_busy` is no longer a handoff result.

Update the learning docs that say the handoff reply is a card with `reply`: `docs/learning/03-data-flows.md`, `docs/learning/06-cometmind-features.md`, and the handoff row in `docs/learning/02-architecture.md`.

Old transcripts keep their stored tool output. The parser may still read an old result that has `reply` and no `status`, and render the same card. New calls do not write that shape.

## Tests

- The tool returns `pending` and `session_id` before the target turn ends.
- The caller can run another tool after the handoff returns and before the target finishes.
- Two handoffs to two personas can both be running before either result is written.
- A handoff to a busy target appends the question, returns pending, and runs that question after the current run.
- The 7th hop returns `handoff_limit` and does not start a target turn.
- A pending result renders the Messaged card and opens that persona and session. It does not show `reply`.
- A result that arrives during the caller turn becomes one follow-up step. The model sees `session_id`, status, and `reply`. The thread does not gain a second card.
- A result that arrives after the caller turn starts one new run on that session without a user message. The model sees `session_id`, status, and `reply`.
- Two results that arrive during that follow-up run are injected into it. They do not start a second run.
- A result that arrives after the follow-up run has finished starts another run.
- Cancelling the caller's original run cancels a target run that handoff started.
- Cancelling the follow-up run stops that acceptance turn and does not start another one for the same result.
- A file id the caller does not own is rejected before the target run starts.
- A stored tool result with `reply` and no `status` still renders the Messaged card.

## Out of scope

Durable resume across process restart. A per-persona concurrency cap beyond the existing run lock. A reply preview on the card. Reactions, managed file transfer, or a shared channel. Changing subagent spawn. Changing jobs or scheduled jobs.
