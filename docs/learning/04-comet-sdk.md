# 04 - comet-sdk (LLM I/O Library)

> **Prerequisite:** [03-data-flows.md](./03-data-flows.md)  
> **Next:** [05-cometmind-runtime.md](./05-cometmind-runtime.md)

## Purpose

`comet-sdk` handles input and output (I/O) for large language models (LLMs). It translates between CometMind and each provider so that CometMind can send requests and read replies in the same way across providers.

Whether the request goes to Anthropic Messages, OpenAI Chat Completions, ChatGPT Codex, or xAI Grok, CometMind uses one `Provider` interface and the same set of event names.

The SDK stops there. It does **not** run the agent loop, execute tools, manage sessions, save data, or control the UI.

## The Provider interface

```go
type Provider interface {
    ID() string
    Stream(ctx context.Context, req *Request) (<-chan Event, error)
}
```

Every provider returns one of two results:

- A **pre-stream error** if the request fails before the first event. For example, the provider may reject the API key or sign-in, receive too many requests in a short time, or report a bad request.
- A **Go channel** that delivers events as the reply arrives. It closes on `DoneEvent`, `ErrorEvent`, or when the stream reaches its end (EOF).

## Core types

| Type | Role |
|------|------|
| `Request` | Messages, tools, system prompt, max tokens, temperature, provider options |
| `Message` | One turn: role, content blocks, and optional reasoning |
| `Block` variants | A message can contain different kinds of blocks: `TextBlock`, `ReasoningBlock`, `ToolCallBlock`, `ToolResultBlock` |
| `Tool` | JSON-schema tool definition for the model |
| `Event` variants | `TextDeltaEvent`, `ReasoningDeltaEvent`, `ToolCallDeltaEvent`, `StepFinishEvent`, … |
| `TokenUsage` | Input, output, and cache token counts per step |
| `ProviderConfig` | Base URL, HTTP client, timeout, retry count, auth |

Models count text in small units called tokens. `Request.MaxTokens` limits how many tokens the model can generate in one step. Before calling the provider, CometMind sets it to `min(current model output limit, 32,000)`. Using `min` keeps the step within both limits. The SDK only uses the provider default if the caller leaves the field at `0`.

Providers use different names for why a reply ended. `NormalizeFinishReason` maps them to four values: `stop`, `tool_use`, `max_tokens`, and `error`.

## Package layout

```text
comet-sdk/
├── sdk.go              Public API and types
├── errors.go           AuthError, RateLimitError, ServerError, StreamError
├── llm/
│   ├── stream.go       StreamMessage (primary CometMind entry)
│   ├── collect.go      Collect, GenerateText, GenerateMessage
│   └── *_test.go       Unit + live tests
├── provider/
│   ├── anthropic/      client.go, convert.go, stream.go, fixtures/
│   ├── openai/         client.go, convert.go, stream.go, fixtures/
│   ├── codex/          ChatGPT Codex adapter (subscription session)
│   ├── openairesponses/ OpenAI Responses adapter (OpenCode Go models)
│   └── xai/            xAI Grok adapter (subscription session)
└── internal/
    ├── oauth/          Shared helpers for subscription sign-in
    ├── providerbase/   Endpoint helpers, HTTP error classification
    ├── responsesproto/ Responses format shared by Codex and OpenCode Go
    ├── retry/          Exponential backoff for pre-stream failures
    └── sse/            SSE frame scanner
```

The providers share code for retries and streaming. When a request fails, exponential backoff increases the wait between retries. Once the reply starts, the frame scanner reads one server-sent event (SSE) at a time. Subscription providers use a saved sign-in session instead of an API key. They can also borrow a session from an existing login.

## StreamMessage - the API CometMind uses

`llm.StreamMessage(ctx, provider, req)` returns a `*MessageStream`:

```text
1. Start provider.Stream in background goroutine
2. MessageStream.run():
   - Forward substantive events to Events() channel
   - Suppress ErrorEvent/DoneEvent from public channel
   - Accumulate text, reasoning, tool calls, usage
3. Caller drains Events()
4. Caller calls Result() → final message + error
```

While a Go task (goroutine) runs in the background, you can read text, reasoning, and tool calls from the public channel. The stream handles the final done or error event internally. Keep reading until the channel closes, then ask for the result.

Source: `comet-sdk/llm/stream.go`

Outside tests, GitNexus finds only one caller of `StreamMessage`: `Runner.Run`.

### Invariants

If you change how the SDK handles a stream, check these rules first.

| Rule | If the rule is broken |
|------|------------------------|
| Read from `Events()` until it closes before calling `Result()` | The caller and the stream can end up waiting for each other forever (deadlock) |
| Providers must close the channel after the final event | A background goroutine may never finish |
| `Request.Options` must not override fields the SDK sets | The provider may receive an invalid request body |
| Keep reading after OpenAI sends the finish reason | Token counts can arrive later and get lost |
| Remove invalid characters from Anthropic tool call IDs before sending them | The API may reject the request |

## Provider implementation pattern

Each provider follows the same steps:

```text
constructor(config) → Provider
  Stream(ctx, req):
    convert SDK Request → wire JSON
    POST streaming endpoint (with retry for pre-stream)
    scan SSE body
    convert wire events → SDK Events
    emit DoneEvent or ErrorEvent
    close channel
```

### Anthropic (`provider/anthropic/`)

- Uses Anthropic's Messages API.
- Builds content blocks as small updates (deltas) arrive in the stream.
- Records cache token usage in `TokenUsage`.
- Removes invalid characters from tool call IDs before sending them.
- Retries when Anthropic returns 529 because the service is too busy.

### OpenAI (`provider/openai/`)

- Formats requests to match the Chat Completions API.
- Sends `stream_options.include_usage` so the response includes token counts.
- Uses the index to match each update to the right tool call when several calls are in progress.
- Accepts `reasoning_content` as another name for the reasoning text returned by reasoning models.

### Codex (`provider/codex/`)

- Uses the sign-in method and endpoints specific to ChatGPT Codex.
- Reuses the subscription's saved OAuth session from `~/.codex/auth.json` (or `$CODEX_HOME/auth.json`). `codex.Login` can create it with the browser or device-code flow.
- CometMind or the Codex CLI handles sign-in, so Cometline settings do not store an API key.

### OpenAI Responses (`provider/openairesponses/`)

- Connects OpenCode Go models marked with `@ai-sdk/openai` to the Responses API using an API key.
- Sends `store: false` so the provider does not store the turn. With `include: ["reasoning.encrypted_content"]`, the client can send the encrypted reasoning back in a later step.
- Uses the same fallback rules as Codex when a model does not support `max_output_tokens`, reasoning summaries, or encrypted replay.

Codex and OpenCode Go use the same HTTP message format. The shared package `internal/responsesproto` converts requests and parses SSE events such as `response.completed`, `response.incomplete`, and `response.failed`. It also captures encrypted reasoning state and classifies errors.

### xAI (`provider/xai/`)

- Uses a Grok subscription or borrows an existing session.
- Stores the session token at `~/.cometmind/xai/auth.json`. `xai.Login` creates it with the device-code flow.
- Connects to CometMind through `cometmind/internal/provider/factory.go`, just like the other providers.

## API-key vs subscription providers

| Kind | Methods | Auth |
|------|---------|------|
| API key | `anthropic`, `openai`, `openai-compatible`, `opencode-go` | Key in settings / env (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, …) |
| Subscription session | `codex`, `xai` | Local auth JSON; CometMind handles sign-in and discovery |

For subscription providers, the app asks CometMind to start sign-in or check for a saved session through `/api/v1/provider-auth`. `cometmind/internal/providerauth` manages each sign-in and uses the `login.go` files in the SDK.

## Error handling

Each error in `errors.go` has its own Go type, so callers can tell what went wrong without matching the text of an error message.

| Error | When |
|-------|------|
| `AuthError` | The server rejects the sign-in or API key (401/403) |
| `RateLimitError` | Too many requests (429). The error includes `RetryAfter` |
| `ServerError` | The provider reports a server failure (5xx) |
| `StreamError` | Parsing or the connection fails after the stream starts |

`internal/providerbase` classifies HTTP responses consistently across providers. For example, when a provider limits requests, the caller can check `RetryAfter` to see how long to wait.

## Retry behavior

`internal/retry` retries HTTP failures (429, 5xx, including Anthropic 529) only **before the stream starts**. Once the SSE body starts, the SDK reports failures as `StreamError` instead of retrying. CometMind can still retry a dropped stream through `cometmind/internal/agent`.

## Testing strategy

| Test type | Location | Requires API key? |
|-----------|----------|-------------------|
| Unit/parser | `provider/*/stream_test.go`, `fixtures/` | No |
| StreamMessage | `llm/stream_test.go` | No |
| Live | `*_live_test.go` with `//go:build live` | Yes |

```bash
cd comet-sdk
make test          # CI-safe
make test-live     # Requires ANTHROPIC_API_KEY / OPENAI_API_KEY
```

You can run `make test` in CI without a live API key.

Parser tests use saved samples of SSE streams from `provider/*/fixtures/`. Update these fixtures in the repository when you change how the parser handles events.

## Adding a new provider

1. Create `provider/<name>/client.go`, `convert.go`, `stream.go`
2. Implement `cometsdk.Provider`
3. Use `internal/sse` for SSE parsing
4. Use `internal/retry` and `internal/providerbase`
5. Convert provider-specific events to the shared SDK event types before sending them to the caller.
6. Add fixtures and unit tests
7. Register the provider in `cometmind/internal/provider/factory.go`
8. Add provider defaults and validation in `cometline/src/lib/features/settings/schema.ts`, and model discovery in `cometmind/internal/discovery/models.go`
9. Add UI in `SettingsProvidersPanel.svelte`. If the provider uses a subscription, add its sign-in flow in the SDK and in `cometmind/internal/providerauth`.

## Mental model

`comet-sdk` translates each provider's response into SDK events as the reply arrives:

```
Provider wire format  →  cometsdk.Event channel  →  assembled Message + TokenUsage
```

CometMind reads the events and gets the assembled message and token counts. Only the SDK needs to understand the provider's original format, which stays behind the `Provider` interface.

## What's next

[05-cometmind-runtime.md](./05-cometmind-runtime.md) shows how CometMind uses `StreamMessage` and runs the agent loop.
