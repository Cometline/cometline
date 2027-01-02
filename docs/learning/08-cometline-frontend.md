# 08 - cometline Frontend (SvelteKit)

> **Prerequisite:** [07-cometline-desktop.md](./07-cometline-desktop.md)  
> **Next:** [09-contracts-codegen.md](./09-contracts-codegen.md)

## Purpose

The **renderer** draws the chat, jobs, and settings screens. It also manages skill drafts, mini-window routes, and navigation between sessions.

As the model writes a reply, CometMind sends it to the renderer in small pieces. During **streaming**, the renderer turns each group of events into an update to the chat. This step is called **reduction**.

The renderer reads data only through CometMind's API. It uses **REST** to request data and **SSE** (Server-Sent Events) to receive live updates from the server.

The renderer keeps enough state to display the conversation, but CometMind remains the source of truth for messages, tool results, jobs, and memories.

## Tech stack

| Layer | Choice |
|-------|--------|
| Framework | SvelteKit 3 + Svelte 5 (runes: `$state`, `$derived`, `$effect`) |
| Language | TypeScript strict mode |
| Styling | Tailwind CSS v4 |
| State | Module-level Svelte 5 `$state` singletons; `$state.raw` on hot collections |
| API client | Hand-written `cometmind.ts` + generated OpenAPI types |
| Tests | Vitest, Storybook |

Svelte 5 uses runes such as `$state` to track changes in the UI. Each store has one shared instance, so components can read the same data. For lists that change often, such as a streaming transcript, `$state.raw` lets the renderer replace the list without tracking every nested field. TypeScript checks the code more closely in strict mode.

Patterns reference: `cometline/docs/FRONTEND_PATTERNS.md`

## Route structure

When you open a page, its route decides what to display. The shared layout handles startup tasks and keeps checking the connection while you move between pages.

| Route | File | Role |
|-------|------|------|
| `/` | `routes/+page.svelte` | Start the most recent session, or create an empty saved session |
| `/session/[id]` | `routes/session/[id]/+page.svelte` | Show the active chat and reuse `ChatView` when you switch sessions |
| `/gallery` | `routes/gallery/+page.svelte` | Copy, download, or delete generated or presented media. Warn if the session is gone |
| `/jobs` | `routes/jobs/+page.svelte` | Show the jobs board and open job details in a side panel |
| `/skills` | `routes/skills/+page.svelte` | Browse skills, filter by tag, and open a draft from the same page |
| `/skill-drafts` | `routes/skill-drafts/+page.svelte` | Review a draft and decide whether to accept it as a skill |
| `/settings` | `routes/settings/+page.svelte` | Open settings directly, outside the usual app frame |
| `/mini`, `/mini/session/[id]` | `routes/mini/` | Compact mini-window chat |
| Layout | `routes/+layout.svelte` | Check server health regularly, load settings, set up the workspace, and listen for runtime events over SSE |

**Critical:** When you navigate between `/session/[id]` pages, the route keeps `ChatView` mounted instead of removing it and creating a new one.

`ChatView` connects its controller to the new `sessionId` and reads a snapshot of that session's current state from the store. Within the view, `ChatThread` uses a stable ID as the key for each row.

This lets you switch sessions without losing your scroll position or the Markdown that has already arrived. Replies can continue streaming in the background.

## Store architecture

Components that import a store from `src/lib/stores/` share the same instance and see the same Svelte 5 `$state` updates.

| Store | File | Owns |
|-------|------|------|
| `chatStore` | `chat.svelte.ts` | Transcript, streaming, abort, SSE application |
| `sessionStore` | `session.svelte.ts` | Session list, selection, pending first message |
| `settingsStore` | `settings.svelte.ts` | Keeps draft provider settings and runs the steps to save them |
| `modelStore` | `model.svelte.ts` | Combines model options into one list for the picker |
| `shellStore` | `shell.svelte.ts` | Sidebar, settings modal, composer focus, session-scoped workspace-panel integration |
| `connectionState` | `runtime.svelte.ts` | Regularly checks the health of the CometMind process running alongside the app and tracks the connection |
| `memoryToastStore` | `memory-toasts.svelte.ts` | Shows notices outside chat when `/events` reports memory updates or compaction |
| `inboxStore` | `inbox.svelte.ts` | Tracks the inbox summary, side panel contents, replies, and items you dismiss |
| `terminalStore` | `terminal.svelte.ts` | Renderer snapshots of main-process terminal sessions |
| `skillDraftsStore` | `skill-drafts.svelte.ts` | Draft summary and background refresh state |
| `unreadSessionOutputStore` | `unread-session-output.svelte.ts` | Cross-session unread output markers |

For example, when CometMind shortens stored memories during compaction, the renderer shows a notice without adding a row to the conversation.

### Default model

`ProviderSettings` includes `defaultModelId` and `defaultProviderId`. `modelStore.setProviders()` selects the default on startup. `modelStore.selectDefault()` resets to that default when you return home. Set this under Settings → Providers → Model roles.

### Persisted message context

While writing a message, you can attach workspace files or selected lines, web pages, terminal selections, and references to earlier assistant replies.

The composer sends each reference as `MessageContextRef` metadata, separate from the message text. The backend saves these references with the message.

When you reopen the conversation, `MessageContextChips.svelte` turns the saved references back into small labels you can click to open the original items.

Keep each reference small. The transcript only needs a stable source, label, and role to reopen the item. Include the content itself in the turn payload only when the turn needs it.

### chatStore.send - the streaming loop

```text
send(sessionId, content, options):
  1. Reject a second active stream for the same session
  2. Create a per-session stream handle + AbortController
  3. Optionally stage/add the user bubble
  4. for await (event of streamMessage(...)):
       batch token-like deltas until the next animation frame
       flush before structural events (tool, error, done, etc.)
       reduce into that session's cached ChatItem[]
  5. finally: flush pending deltas, synthesize done if needed,
       clear streaming state, guarantee visible feedback
```

The chat can show your message before the request finishes. As the reply arrives, the store groups small text updates into batches. Before an event adds or changes a row, the store applies any waiting text so it appears in the right order. If the stream ends without a `done` event, the store creates one.

`chatStore` keeps a separate transcript cache and stream handle for each session. Changing routes leaves other sessions' replies running.

`writeSessionItems()` updates the current view and sends a snapshot of the new state to other windows.

To follow the loop in `chat.svelte.ts`, search for `send`, `scheduleBatchForSession`, `applyEventToSession`, and `writeSessionItems` by name rather than by line number.

When you cancel a reply, `chatStore.cancel()` aborts the controller and calls `DELETE .../runs/current`.

## HTTP/SSE client

The UI calls the functions in `src/lib/client/cometmind.ts` to make REST requests and read SSE streams from CometMind.

### Key functions

| Function | Purpose |
|----------|---------|
| `createSession` | POST /sessions |
| `listSessions` | GET /sessions |
| `getSessionMessages` | GET /sessions/{id}/messages |
| `streamMessage` | POST /sessions/{id}/messages → async generator of StreamEvent |
| `abortSession` | DELETE /sessions/{id}/runs/current |
| Workspace file helpers | List/read/write previewable workspace files |
| Memory/MCP/jobs/skill-draft helpers | Settings and feature API calls |

### streamMessage internals

```text
POST with Accept: text/event-stream
  → read response.body with ReadableStream
  → parse SSE frames (data: {...})
  → yield parsed StreamEvent objects
```

## Type system

The types in `src/lib/types.ts` describe the data CometMind sends over the network and the rows the renderer builds from it.

| Type | Mirrors |
|------|---------|
| `Session` | Session resource |
| `ProviderConfig` / `ProviderSettings` | Settings JSON |
| `TranscriptItem` | GET messages response row |
| `StreamEvent` | SSE frame union |
| `ChatItem` | Renderer-only row model (not on wire) |

An SSE frame can carry several kinds of events. The `StreamEvent` union describes the possible shapes so the renderer can handle each kind separately.

The API sends transcript rows, but the renderer builds its own `ChatItem` for each conversation row. It uses this extra state to show pending activity, split reasoning into sections, track tool timing, and display subagent progress.

The thread fold controller tracks which sections you expand or collapse. The transcript model does not store those choices.

## SSE reducer

The reducer in `src/lib/reducers/chat.ts` uses pure functions to calculate the next chat state from the current state and an event. These functions never fetch data or change state outside the reducer.

### Entry points and ownership

When you reopen a chat, the renderer builds rows from the saved transcript. Once a live reply starts, the reducer updates those rows as events arrive.

| Function | When |
|----------|------|
| `initChatState` | Create an empty reducer state |
| `reduceChatState` | Public event reducer; selects the hot or structural path |
| `reduceChatStateDelta` | Private shallow-copy path for token-like events |
| `itemsFromTranscript` | Convert rows from the GET response into UI rows in `stores/chat-transcript.ts` |

Token updates arrive often, so the reducer takes a faster path. It makes a shallow copy of the list and reuses unchanged objects instead of copying every row.

`chatStore.loadTranscript()` fetches the transcript and publishes the cached result. Saved rows have a different shape from live SSE events, so the store converts them outside the event reducer.

### Event handling rules

| Event | Reducer behavior |
|-------|------------------|
| `text_delta` | Append to current assistant bubble |
| `reasoning_start` | Open reasoning block on assistant |
| `reasoning_delta` | Append to reasoning block |
| `tool_call` | Create tool row matched by ID |
| `tool_result` | Fill output on matching tool row |
| `step_finish` | Mark the step as finished and keep the current assistant row |
| `context_budget` | Update the active session's context-budget snapshot |
| `assistant_image` | Attach saved media to the current assistant row |
| `subagent_started` | Create the child-agent progress row |
| `subagent_progress` | Update subagent bubble |
| `subagent_finished` | Mark the subagent as finished |
| `memory_injected` | Render retrieved memories in the assistant activity timeline |
| `turn_status` | Show pre-output activity status |
| `turn_recover` | Restore partial stream state after mid-turn failure |
| `error` | Auth errors → settings hints; others → error row |
| `done` | Clear streaming flags |

A step can finish before the reply does. Keeping the assistant row lets the next step continue in the same bubble.

Memory updates follow a different path. In `+layout.svelte`, the renderer listens to `GET /api/v1/events`. The handler in `memory-toasts.svelte.ts` shows notices for `memory_updated` and `memory_compaction_completed` instead of adding chat rows.

### Immutability contract

```text
token-like event:
  shallow-copy ChatItem[] → update active assistant/reasoning → publish

structural event:
  clone ChatState/items → add/remove/relink rows → publish
```

The reducer leaves the input state unchanged and publishes a new array reference after each update.

Copying every row for every token would waste CPU time. Editing the existing array would save that work, but readers of `$state.raw` would miss the update because the array reference would stay the same.

## Performance architecture

Electron serves the renderer from the local `app://bundle`, so download speed is rarely the issue.

Before the first screen appears, the app reads files from disk, parses and runs JavaScript, and sets up the reactive objects that keep the screen in sync with the data. During a chat, the renderer also has to process frequent events and draw long transcripts.

The frontend limits how much code it loads at startup and how much work it does for each new token during streaming.

### Startup work: critical, idle, and on demand

The main window first loads the frame around the page (the window chrome) and the active route. Once the first screen is ready, the app can load other panels while idle. Some features, such as the intro, load only when you open them.

```text
initial main-window path
  +layout.svelte
    → health/runtime SSE/settings/workspace initialization
    → AppShell core chrome + RuntimeOverlay
    → home/session route

idle after mount (deadline: 1.5 s)
  → preload WorkspacePanel
  → preload InboxDrawer

on demand
  → IntroAnimation when intro opens
  → WorkspacePanel immediately if opened before idle preload
  → InboxDrawer immediately if opened before idle preload
```

After the shell appears, the app schedules the workspace and inbox panels to preload during idle time, with a deadline of 1.5 seconds.

What if you open a panel before the preload finishes? `AppShell.svelte` saves the promise from each dynamic import, so your click and the preload share one request.

If Workspace Panel or Inbox fails to load, the app clears the promise and offers a retry button. If the intro fails, the app closes the overlay so you can still use the page.

A new inbox note triggers a brief in-app notice (a toast) in the main and mini windows, unless the inbox drawer is already open. The settings window shows no toast, and the app sends no desktop notification for the note.

If the shell leaves the page before the preload callback runs, the app cancels the callback.

Loading panels later changes when the app does the work, not which features you can use.

The main window normally waits until it is idle to run the code for Workspace Panel and Inbox. That way, it can draw the first screen without waiting for CodeMirror, the terminal, file previews, Git diffs, Inbox Markdown, or related components.

Once the preload finishes, those components still take up memory.

`shellStore` and `terminalStore` keep each session's panel state even when the panel code has not loaded yet. `WorkspacePanel.svelte` displays the session's content, history, expanded folders, and editor, web, and terminal state.

When the panel loads or mounts again, it reads from the same stores rather than keeping its own copy of the state.

Until the panel's JavaScript loads, Back and Forward use the session history. They don't try to call the panel through a reference that isn't connected yet.

Current startup limits:

- `AppShell` still imports `SettingsModal`, `SetupWizard`, and `FileSearchModal` statically, so they load with the shell.
- The mini and settings windows also run the shared root layout. It handles health checks, runtime SSE, the Inbox summary, skill draft refreshes, and session loading. Only some of this work is limited to the main window.
- Idle preloading helps the window appear and respond sooner, but a long main-window session can still parse just as much code.

### Permanently smaller resource sets

For icons and syntax highlighting, the app ships a smaller set of resources. The table shows what users see when a file or language falls outside that set, and when math needs extra styling.

| Resource | Current boundary | Tradeoff |
|----------|------------------|----------|
| Material file icons | Curated filename/extension map + explicit SVG glob | Unknown or uncommon files use the generic file icon |
| Shiki | `createHighlighterCore`, JavaScript regex engine, one theme, explicit grammars | Unsupported language hints fall back to escaped plaintext |
| KaTeX CSS | Dynamic import only after rendered HTML contains KaTeX markup | The first math render loads the CSS once |

For example, an unfamiliar file still has an icon. If Shiki doesn't recognize a language, the renderer shows the code without syntax colors and escapes special characters so the browser treats them as text.

The icon resolver imports only selected SVGs rather than the full Material Icon Theme manifest and every SVG. `?url&no-inline` gives those icons stable asset URLs. Unlike idle preloading, this reduces the size of the packaged app.

Each renderer shares one module-level promise for the Shiki highlighter. Assistant Markdown and Git diffs both use it. If setup fails, the renderer clears the promise so the next render can try again.

Shiki uses the JavaScript regex engine, so the app doesn't need the WebAssembly (WASM) version of Oniguruma. Before checking whether it has highlighting rules for a language, the renderer maps alternate names to the same language name.

The Markdown module still includes KaTeX JavaScript, but the stylesheet no longer loads on every page. `renderMarkdown()` waits for the CSS import only when the parsed HTML contains `class="katex`. Routes and messages without math skip this work.

### Streaming hot path

```text
SSE token events
  → per-session pendingBatchEvents
  → one requestAnimationFrame callback
  → selective reducer cloning
  → $state.raw ChatItem[] assignment
  → keyed thread rows update
```

The store can group `text_delta`, `reasoning_delta`, `reasoning_start`, and `step_finish` into a single batch. It applies the waiting updates before handling a tool call, error, or completion event so the conversation stays in order.

The `finally` block applies any remaining text, even if you cancel the reply or the stream breaks.

For transcript arrays and other collections that change often, the renderer uses `$state.raw` and replaces the collection reference. Svelte can then detect the update without wrapping nested objects in proxies to track individual changes.

For a text update, the reducer makes a shallow copy of the item array. It makes a full copy only for structural events that change which rows exist or how they are organized.

Parsing Markdown and highlighting code can take longer than updating the transcript. During streaming, `AssistantMarkdown.svelte` limits this work to about once every 40 ms.

If an earlier render finishes late, the component checks its version and ignores the outdated result. It skips rendering altogether when the cache key for the content and resources hasn't changed.

`markdown/render.ts` reuses two Marked instances and caches up to 128 active entries of highlighted code.

### Session switching and multiple windows

`chatStore` keeps transcript items, errors, context budgets, and stream handles for each session ID. Switching routes changes which session you see while streams in other sessions keep running.

The session route keeps `ChatView` mounted. `ChatThread` reads a snapshot of the `$state.raw` items and uses stable keys for turns and items. This lets the browser reuse the same page elements (DOM nodes) and preserve their scroll positions.

The main and mini windows share session metadata, transcript snapshots, streaming flags, and unread markers through `BroadcastChannel('cometline-window-sync')`. Neither window needs to ask the backend for each new token.

Both windows use `switchSpace` in `actions/switch-space.ts`. Changing only the avatar would leave the mini window on the old session. If the space preview is ready, the switch reuses its session list instead of fetching it again.

Each `chat-items` message includes the entire `ChatItem[]` snapshot. The longer the transcript, the more work it takes to copy the list and send it between windows.

### Thread rendering tradeoffs

`ChatThread` groups rows into turns. Under each assistant reply, it stacks the related reasoning, tool calls, memory updates, and subagent activity.

The thread hides the separate rows for those entries so you don't see them twice. It also waits until the next animation frame to adjust scrolling rather than doing so for every token.

If a reasoning entry ends early and continues in the next entry, `coalesceReasoningEntries` joins the consecutive pieces into one Thinking block. You can expand it with a single button.

The thread is **not virtualized**. It doesn't limit rendering to the rows currently on screen. Instead, it groups updates, hides rows when appropriate, and uses stable keys so only the parts that change need to update.

If very long transcripts become slow, one option is to render only a slice of the list at a time. With this approach, called windowing, you still need to search the whole session and keep the text from jumping as rows load.

A standard list component may not handle the other chat behaviors. Check that the first-turn flight animation still plays, expanded activity stays open, and live replies continue to update.

### Measurement boundaries

The repository doesn't include a special build for profiling, timestamps for startup steps, or a script that reports bundle size.

These measurement tools stay out of the shipped app. Measure the current build rather than relying on numbers from an old report.

When you judge a change:

1. Compare the files the first page loads separately from all the files the build produces. Loading a panel later can reduce the work on the initial route without shrinking the full build.
2. Use a production Electron build, not only Vite dev mode.
3. Close the app fully before each launch and repeat the test on the same hardware. Report the median launch time and the p95, the time within which 95 percent of launches finish. Changes in raw or gzip bundle size can help explain the results, but they don't measure launch time.
4. Measure a long active stream and a long transcript separately from startup. Bundle size won't tell you how much time the reducer, Markdown rendering, DOM updates, or communication between windows take.
5. After changing when code loads, try reopening a panel after a failure. Switch sessions during a background turn, check that the mini window stays in sync, and test the first-turn flight animation and the fallback for unsupported code languages.

## Component map

Start with the component for the part of the screen you're working on. For example, the sidebar lists sessions, but the space picker decides how each persona appears there.

| Component | Role |
|-----------|------|
| `AppShell.svelte` | Draws the window frame and sidebar, handles shortcuts, and loads panels as needed |
| `Sidebar.svelte` | Session list, search, delete, and the space picker |
| `sidebar/SpacePicker.svelte` | One radio per persona. The mark uses `faceActionForSpace`. An unread space gets a `.notify-dot`. |
| `ChatView.svelte` | Reactive session binding, first-turn presentation, and controller adapters |
| `conversation-controller.ts` | Per-session turn queues, send sequencing, pending-message and transcript-load decisions |
| `chat-view-controller.svelte.ts` | Composer placement and view-level turn actions |
| `ChatThread.svelte` | Groups and renders keyed turns from `ChatItem[]` |
| `Composer.svelte` | Textarea, model picker, stop, attachments |
| `WorkspacePanel.svelte` | Loads on demand and hosts workspace files, web pages, Git, and the terminal |
| `inbox/InboxDrawer.svelte` | Loads on demand and shows the Inbox side panel |
| `SettingsPanel.svelte` | Shell for modular settings sections |
| `settings/SettingsProvidersPanel.svelte` | Providers + model roles |
| `settings/SettingsMemoryPanel.svelte` | Memory + compaction actions |
| `settings/SettingsConnectorPanel.svelte` | Connector catalog, MCP servers, tests, reconnect, OAuth, Cursor import |
| `settings/SettingsModelRolesPanel.svelte` | Generation and embedding model roles |
| `settings/SettingsCometMindPanel.svelte` | Runtime controls, including whether to delegate coding tasks |
| `JobsPage.svelte` / `JobsKanbanBoard.svelte` | Display the jobs board |
| `SkillDraftsPage.svelte` | Draft skill review and promotion |
| `FilePreview.svelte` / `FileEditor.svelte` | Workspace file panel |
| `RuntimeOverlay.svelte` | Blocks UI while sidecar connects |
| `SubagentMessageRow.svelte` / `SubagentPanel.svelte` | Harness / general subagent progress |
| `UpdateButton.svelte` | Lets users control automatic updates |

For example, when you connect an external tool through MCP, the connector panel lets you test the connection or authorize access with OAuth. In the chat, controller adapters connect actions on the screen to the code that handles each turn.

### Workspace panel

Each session keeps its own Wiki, Workspace, Changes, Web, and Terminal views. Switching sessions leaves the other session's panel state intact.

`workspace/workspace-panel-state.ts` calculates how the panel state should change without touching the screen. `shellStore` applies those changes to the reactive session maps and manages panel history, focus, and visibility in Electron.

`WorkspacePanel.svelte` provides the toolbar and routes actions to the right component. `WorkspaceWebSurface.svelte` manages the webview from startup to close and captures pages. `WorkspaceFileSurface.svelte` handles the editor layers, and `TerminalPanel.svelte` manages the terminal. In `GitChangesBrowser.svelte`, the Changes tab uses `GitDiffView.svelte` for the selected diff, while the Graph tab uses `GitGraphView.svelte`.

If you select another file while you have unsaved edits, the shell waits for the editor to ask whether you want to leave. If you cancel, the current path and draft stay unchanged.

Electron watches the active workspace and groups file and Git changes into signals. The layout receives these signals through the preload bridge and updates the workspace refresh state.

When a file changes outside the app, the preview shows the change. You can reload the file, keep your unsaved edits, or open a full-page diff to compare the versions.

In CodeMirror, `Cmd+F` opens the find panel at the top of the editor. Outside the editor, `Cmd+F` searches the current chat. Press `Cmd+P` to open Quick Open, then repeat `Cmd+P` to cycle through Wiki, Workspace, and Content. Content searches file text and opens the matching line. You can make Content the default in Settings. `Cmd+Shift+F` searches chats.

#### Git graph

The Graph tab shares the Git view with Changes, so it doesn't need a separate workspace panel mode. `createGitGraphViewController` in `git-graph-view.svelte.ts` requests 80 entries at a time from `GET /api/v1/workspaces/git/graph`. Scroll to load the next page. Refresh calls `POST /api/v1/workspaces/git/fetch` and then reloads the local graph, even if the fetch fails.

Click a commit to request its details from `GET /api/v1/workspaces/git/commit-detail` using its SHA. Select a file to see its diff for that commit. The branch and tag menus call the Git endpoints for checkout, create, rename, delete, push, and push-tags. Push never forces an update. In Changes, you can still stage, unstage, discard, and review working-tree diffs.

### Conversation orchestration

`ChatView.svelte` assembles the screen, while two controllers manage what happens during a conversation.

For example, when you send the first message, the conversation controller can show your message before the request finishes and decide whether to skip loading the transcript. The view controller tracks whether the composer is centered (hero) or docked.

| Owner | Responsibilities |
|-------|------------------|
| `conversation-controller.ts` | Session-scoped turn queues, staged user rows, send sequencing, pending first-message consumption, transcript-load gating, cancellation, title refresh |
| `chat-view-controller.svelte.ts` | Hero/docked composer state, enqueue/cancel adapters, view-level commands |
| `ChatView.svelte` | Bind the current session, expose reactive snapshots, adapt desktop/mini first-turn flights, render thread/composer states |

The module keeps a queue for each session ID. Even after you leave the original `ChatView` route, the queue continues processing turns until it is empty. When you return, the controller reconnects the visible view to the queue's change notifications.

Because the queue belongs to the session, `ChatView` can stay mounted and switch to another session while earlier turns run in the background.

## Slash commands and skills

`src/lib/features/skills/slash-commands.ts` defines the built-in commands:

- Built-in: `/change`, `/clear`, `/compact`, `/cstack-mode`, `/create-skill`, `/deslop`, `/model`, `/job`
- The filter ranks commands by how closely they match what you type. A match at the start of a name scores 3, a match elsewhere in the name scores 2, and a match in the description scores 1.
- Workspace skills are discovered through the CometMind API.

What happens next depends on the command. `/change`, `/model`, and `/job` open pickers. The client handles `/clear` locally, while `/compact` shortens the current session. `/create-skill` expands into an agent prompt. `/cstack-mode` also builds a prompt, but sets `agentMode` to `cstack` for that send only. The saved session mode stays the same. A discovered skill follows the normal conversation path.

In `slash-commands.ts`, `isLocalSlashCommand` marks `/change`, `/clear`, `/compact`, `/model`, and `/job` as local. The composer clears these commands after they run, so reopening the session must not bring them back as drafts. `/cstack-mode`, `/create-skill`, `/deslop`, and discovered skills are not local commands. The composer still restores ordinary unsent prompts.

The Skills page is `/skills`. Search matches name, description, path, and tag. Tag chips filter the list. A skill written by the hidden review can show a recent badge until you open the page. Self-improvement skills can also show an expiry label, such as "archives in N days". A pinned skill does not expire.

The page has three tabs: drafts, skills, and archived. Repeating the skills shortcut cycles those tabs. `nextSkillsTab` owns the order. The archived tab lists skills the curator already archived. It uses the same preview shape as drafts. An archived skill's label counts down to deletion, not to another archive.

The Jobs page views are active, archived, and scheduled. Repeating the jobs shortcut cycles them through `nextJobsView`. The first press still opens the page. The cycle lives in the page, not in a new shortcut.

## Settings UI

Keep settings panels in `src/lib/features/settings/` and validation in `settings/schema.ts`. Reserve `src/lib/components/` for basic components that other features can reuse.

Some controls wait for you to save, while others take effect immediately or start an action. See [../SETTINGS_AND_PERSISTENCE.md](../SETTINGS_AND_PERSISTENCE.md) for details.

1. **Pending-save.** The UI keeps a draft until you choose "Save changes".
2. **Instant-save.** Changes to shortcuts, `openAtLogin`, and the Discord toggle take effect as soon as you make them.
3. **Action-based.** Use these controls to fetch models, sign in to Codex or xAI, compact memory, or manage jobs. You can also test, reconnect, import, or authorize connectors. To start OAuth or renew access, use the remote connector row without opening the editor. The Official Skill Plugin row updates the cstack pack rather than managing an MCP server.

If Fetch models encounters a temporary error, it retries four times (`MODEL_FETCH_MAX_ATTEMPTS`). Models you enter by hand stay in `manualModels` across later fetches. Removing a model from the list also removes its manual entry.

When `AskUserDock` first shows a question, `playAskUserSound` plays `/sound/ask_user.mp3`. It shares the player, mute setting, and volume controls with the completion and error chimes.

The Connector section edits `cometmind.mcp` without creating a separate settings file. When you open it, you see the last catalog from local storage while the app fetches a fresh copy and updates the cache. To choose generation and embedding models, use the Models section rather than a separate provider form.

`settingsStore` combines runtime settings and personas from CometMind with this client’s own preferences. On save, `settings-patch.ts` splits the changes again. Saved secrets arrive as `__REDACTED__`; use `SecretInput.svelte` to edit one.

## Cross-route first-message handoff

A job can prepare a message before the chat opens. In that case, the job passes the message to the session route so the chat can send it after navigation.

```text
producer that must send after navigation (for example a job flow):
  create/fork session
  → sessionStore.queuePendingMessage(sessionId, text, attachments, context)
  goto(/session/{id})

ChatView mounts or sees the new sessionId:
  conversation.bindSession()
  conversation.onMount()
    → takePendingMessage(sessionId)
    → enqueue it in that session's queue
    → skip transcript load while pending/cached/in flight
```

When you start a normal chat, the app creates an empty saved session and opens it. You write the first message in the composer, so there's nothing to pass between routes.

If a message is already waiting, the store uses the session ID to make sure only the intended session can take it.

The queue must show the user row exactly once and start the SSE request exactly once. Navigation can overlap with loading saved messages into the thread. Without both checks, the first message might appear twice or disappear, depending on which operation finishes first.

## Constraints the components do not show

Some rules depend on how several components work together. They're documented here rather than in comments that repeat individual lines of code and can spread to unrelated files.

- The root layout also runs in the mini window and the settings window. Health polling and desktop notifications stay on the main window. A second window polling the same job would raise the same notification again.
- Agent mode is saved on the session. After the composer binds that mode once, a later store refresh must not overwrite the chip. A refresh that only updates the title still carries `agent_mode`. Writing it back would snap a Tab press to the old mode.
- `/cstack-mode` is one turn. It must not call the session patch that the mode chip uses. If it did, the next message would stay in cstack after the slash.
- A space face is derived from the current turn, not from a later pending tool. A reverse scan that returns on that tool keeps the face on `tools` while the assistant is still thinking or composing.
- All faces that follow the pointer share one listener. Giving each face its own `pointermove` handler would cause a style update for every face on every event. With `prefers-reduced-motion`, all faces stay at rest.
- The question card and the todo list already have a dock outside the thread. Their tool rows stay folded. Opening both would show the same control twice.
- Only `AppShell` sets `--workspace-panel-width`. If another component also sets the initial width from `window.innerWidth`, the panel shrinks and then grows when the sidebar opens.
- While saved messages load, the thread stays hidden until the first page is in position. A fixed deadline makes it visible again if loading stalls. Resetting that deadline whenever `threadItems` changes can leave the thread invisible, as in issue 157.
- For a very long assistant reply, skip full Shiki highlighting only while drawing the first screen. Once the transcript loads, the same component renders full Markdown. Don't add a second plain-text mode that waits for scrolling.
- Keep estimated heights for virtual rows within a minimum and maximum so empty turns don't collapse and large estimates don't leave blank space below the spacer. Use the measured height as soon as it's available. If a row above the visible area changes height, adjust `scrollTop` by the same amount to keep the text under the cursor in place.
- When you add older pages above the current messages, increase `scrollTop` by the height of the new content. Otherwise, the view can jump to a blank area.
- Shiki highlighting is async, then cached, because Marked's code renderer is synchronous. If the highlighter fails, the block is escaped plaintext. KaTeX CSS loads only after the HTML actually contains math.

## Frontend data flow diagram

```mermaid
flowchart LR
    subgraph Routes
        HOME["+page.svelte"]
        SESS["session/[id]/+page.svelte"]
        JOBS["jobs/+page.svelte"]
        DRAFTS["skill-drafts/+page.svelte"]
    end

    subgraph Stores
        SS[sessionStore]
        CS[chatStore]
        MS[modelStore]
    end

    subgraph Client
        API[cometmind.ts]
    end

    subgraph Pure
        RED[reducers/chat.ts]
        CC[conversation-controller.ts]
    end

    subgraph UI
        CV[ChatView]
        CT[ChatThread]
        CMP[Composer]
    end

    HOME --> SS
    SESS --> CV
    JOBS --> API
    DRAFTS --> API
    CV --> CC
    CMP --> CV
    CC --> CS
    CC --> SS
    CS --> API
    API -->|SSE events| CS
    CS --> RED
    RED -->|ChatItem[]| CT
```

## Testing

```bash
cd cometline
pnpm run test        # Vitest
pnpm run check       # svelte-check + types
pnpm run lint        # ESLint
pnpm run storybook   # Isolated component development
```

You can test the reducer without starting Electron or CometMind. See `reducers/chat.test.ts` if it's available in your checkout.

## Common frontend bugs

| Symptom | Root cause |
|---------|------------|
| Streaming does not update live | The reducer changes the array in place |
| Session switch loses the stream | The in-flight response is dropped |
| First turn is invisible | Transcript load races navigation |
| Tool call ID does not match after a fork | The fork does not remap IDs |
| Memory settings save stays disabled | The dirty-state check is not a pure derivation |
| Mode chip snaps back after Tab | A store refresh wrote `agent_mode` after the chip already owned it |

For example, when you fork a session, the new session gets a copy of the conversation. Check that each copied tool result still points to the right call. For the memory settings form, check that the code decides whether there are unsaved changes from the current values alone, without changing them.

## What's next

[09-contracts-codegen.md](./09-contracts-codegen.md) shows how OpenAPI, sqlc, and generated clients keep the three modules matched.
