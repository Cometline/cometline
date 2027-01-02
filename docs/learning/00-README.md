# Cometline Learning Guide

What happens between pressing Enter and seeing the first words of a reply? This guide follows a message through Cometline’s desktop app, agent runtime, and model SDK. All three modules live in one Git repository, so you can follow the whole path without switching projects.

If you’re new to the codebase, start with chapter 1. Each chapter builds on the previous one. If you’re working on a specific task, jump to the [quick reference](#quick-reference-by-goal).

The series was written against `v2.1.2` (`65b2b9f1`, the `v2.1.2` release commit). Its main flows were updated for `dev` at `dccb5e0b`. Later commits can change a path or a setting name. When a detail matters, check the code named in that section.

## Who this is for

- New contributors joining the monorepo
- Developers who know one layer (frontend or Go) but need the whole system
- Anyone who wants to know *why* the boundaries exist, not only where the files are

## Reading order

| # | Doc | Time | What you'll learn |
|---|-----|------|-------------------|
| 1 | [01-nutshell.md](./01-nutshell.md) | ~10 min | What Cometline is, the three modules, one message from start to finish |
| 2 | [02-architecture.md](./02-architecture.md) | ~20 min | Ownership rules, dependency direction, contracts the system depends on |
| 3 | [03-data-flows.md](./03-data-flows.md) | ~25 min | Startup, first message, agent loop, settings save/reload, MCP, jobs, packaging |
| 4 | [04-comet-sdk.md](./04-comet-sdk.md) | ~30 min | Provider interface, streaming, retries, tool-call assembly (joining partial tool calls) |
| 5 | [05-cometmind-runtime.md](./05-cometmind-runtime.md) | ~35 min | Turn lifecycle, agent runner, sessions, SQLite, HTTP/SSE server |
| 5a | [05a-output-limit.md](./05a-output-limit.md) | ~15 min | Step output limit, thinking, and context reserve (space kept for the reply) |
| 6 | [06-cometmind-features.md](./06-cometmind-features.md) | ~30 min | Memory, MCP, coding harness, Discord, skills, jobs |
| 7 | [07-cometline-desktop.md](./07-cometline-desktop.md) | ~25 min | Electron main, sidecar lifecycle (start, run, and stop), IPC, settings persistence |
| 8 | [08-cometline-frontend.md](./08-cometline-frontend.md) | ~30 min | SvelteKit routes, stores, SSE reducer, chat/jobs/settings UI |
| 9 | [09-contracts-codegen.md](./09-contracts-codegen.md) | ~20 min | OpenAPI, SSE events, sqlc (generates Go from SQL), generated clients |
| 10 | [10-development-guide.md](./10-development-guide.md) | ~20 min | Build/test commands, extension steps, and how to check them |

**Total:** about 4 hours for a careful first read. Read 01 to 03 quickly if you only need a first look.

## Quick reference by goal

| I want to… | Start here |
|------------|------------|
| Understand the whole system in 10 minutes | [01-nutshell.md](./01-nutshell.md) |
| Follow what happens when I send a chat message | [03-data-flows.md](./03-data-flows.md) → Flow 2 & 3 |
| Understand the reply size limit | [05a-output-limit.md](./05a-output-limit.md) |
| Add a new LLM provider | [04-comet-sdk.md](./04-comet-sdk.md) → [10-development-guide.md](./10-development-guide.md) |
| Add a built-in tool | [05-cometmind-runtime.md](./05-cometmind-runtime.md) → Tools section |
| Fix streaming UI bugs | [08-cometline-frontend.md](./08-cometline-frontend.md) |
| See why a frontend constraint is not next to the component | [08-cometline-frontend.md](./08-cometline-frontend.md) → Constraints the components do not show |
| Change the API or SSE contract | [09-contracts-codegen.md](./09-contracts-codegen.md) |
| Understand MCP OAuth | [06-cometmind-features.md](./06-cometmind-features.md) → MCP section |
| Follow the Git graph in the workspace panel | [08-cometline-frontend.md](./08-cometline-frontend.md) → Workspace panel, and [03-data-flows.md](./03-data-flows.md) → Flow 14 |
| Search an open file or workspace content | [08-cometline-frontend.md](./08-cometline-frontend.md) → Workspace panel |
| Connect a catalog connector, or see why MCP tools are searched | [06-cometmind-features.md](./06-cometmind-features.md) → MCP section, and [08-cometline-frontend.md](./08-cometline-frontend.md) → Settings UI |
| Understand skill review, the wiki, or skill expiry | [06-cometmind-features.md](./06-cometmind-features.md) → Agent Skills |
| Understand coding-harness delegation | [06-cometmind-features.md](./06-cometmind-features.md) → Coding task delegation |
| Understand jobs and scheduled jobs | [06-cometmind-features.md](./06-cometmind-features.md) → Jobs section |
| See why a closed laptop still runs a due schedule | [06-cometmind-features.md](./06-cometmind-features.md) → Scheduled jobs |
| Understand cstack mode, `/cstack-mode`, and the workflow pack | [06-cometmind-features.md](./06-cometmind-features.md) → Cstack workflow mode, and [03-data-flows.md](./03-data-flows.md) → Flow 15 |
| Understand persona spaces, faces, and handoff | [06-cometmind-features.md](./06-cometmind-features.md) → Persona spaces, and [03-data-flows.md](./03-data-flows.md) → Flow 16 |
| Find out why an API call needs a client token | [05-cometmind-runtime.md](./05-cometmind-runtime.md) → Client token |
| Understand inline artifacts (HTML previews in chat) | [08-cometline-frontend.md](./08-cometline-frontend.md) → Inline artifacts |
| Understand settings persistence | [07-cometline-desktop.md](./07-cometline-desktop.md) → Settings persistence + [../SETTINGS_AND_PERSISTENCE.md](../SETTINGS_AND_PERSISTENCE.md) |

## Companion docs (outside this series)

These docs cover one topic in more detail:

- [../SETTINGS_AND_PERSISTENCE.md](../SETTINGS_AND_PERSISTENCE.md): who owns each kind of setting, how the settings dialog handles drafts, and when it saves changes.
- [../FRONTEND_DESIGN_SYSTEM.md](../FRONTEND_DESIGN_SYSTEM.md): how to use named style values (design tokens) for a consistent look.
- [../../ARCHITECTURE_GUIDE.md](../../ARCHITECTURE_GUIDE.md): system overview and contributor map. This is the main source.
- [../../AGENTS.md](../../AGENTS.md): contributor guidelines for decisions that automated checks can’t make. Run `make help` to list project commands.

## GitNexus tips while reading

Along with `ARCHITECTURE_GUIDE.md`, this guide uses the GitNexus knowledge graph, a map of how the parts of the code connect. Run these commands from the repository root to explore it:

```bash
node .gitnexus/run.cjs query "your concept"     # find execution flows
node .gitnexus/run.cjs context "SymbolName" -f path/to/file.go  # callers/callees
node .gitnexus/run.cjs status                   # check index freshness
```

For example, if you’re tracing a missing chat update, use `query` to find the path a message takes. Once you’ve found a function on that path, `context` shows which functions call it and which ones it calls. If the results don’t match your checkout, use `status` to check when GitNexus last indexed the code.

Here’s the path you’ll see throughout the guide:

```
Provider SSE → comet-sdk events → CometMind events → HTTP/SSE → renderer reducer → ChatItem rows
```

Each arrow marks a point where one part of the system passes data to another. When debugging, look for the first point where the update goes missing.
