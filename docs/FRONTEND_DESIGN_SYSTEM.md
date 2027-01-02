# Frontend Design System

This guide describes the current Cometline frontend design system as it exists
today, not as an idealized future state.

Primary source files:

- `cometline/STYLING.md`
- `cometline/docs/FRONTEND_PATTERNS.md`
- `cometline/src/app.css`
- `cometline/src/lib/features/workspace/components/` and `WorkspacePanel.svelte`
- `cometline/src/lib/features/workspace/components/TerminalPanel.svelte` / `TerminalInstance.svelte`
- `cometline/src/lib/features/workspace/terminal-appearance.ts`
- `cometline/src/lib/features/jobs/` and `features/settings/`

## Core Styling Model

Cometline uses a three-layer styling model.

### 1. Global tokens and shared utilities

Source:

- `cometline/src/app.css`

This file owns:

- semantic color tokens
- layout tokens
- motion tokens
- shared utilities like `.content-panel-surface`, `.pane-focus-active`, `.spin`, and `.no-drag`

### 2. Scoped component CSS

Keep component layout and animation here. Do not redefine `.settings-*`, `.btn`, `.switch`, or `.toggle-*` in a component. Change the shared owner instead.

### 3. Tailwind utilities

Tailwind is present, but secondary.

Use it for:

- simple layout tweaks
- quick spacing or flex utilities

Do not use it as a replacement for semantic tokens and component CSS.

## Design system enforcement

Use `cometline/src/app.css` for shared color, radius, spacing and motion tokens. When a second component needs a value, give it a token and use `var(--token)` in both places. Reuse the existing control before writing CSS. This applies to chat, composer, jobs, sidebar, onboarding and every other route.

In `cometline/src/lib/features/settings/components/`, use `SettingsButton`, `SettingsToggle`, `SettingsField`, `SettingsSearchField`, `SettingsSection` and `SettingsPersistenceHint`. Edit `cometline/src/lib/styles/settings-panels.css` for their shared styles, rows and frames. Keep chat bubbles in `chat-bubble.css` and folds in `fold-panel.css`. Terminal preset values belong to `lib/features/workspace/terminal-appearance.ts` because the terminal consumes its own palette.

### Frontend CI

Run `cd cometline && pnpm run lint:colors`. The **Check design system** step in `.github/workflows/ci.yml` runs the guard tests and `scripts/lint-colors.mjs` before type checking. Each finding names a source file, line and replacement.

- `@apply` fails anywhere under `src`, including fixtures and terminal presets.
- The check matches reserved selectors in Svelte styles, local button and switch styles, and literal colors. Only `src/app.css` defines shared color tokens. TypeScript test data and the terminal preset file are not app paints.
- `scripts/lint-styles.mjs` fails when no resting style rule reaches a raw `<button>`, for example after a shared class is renamed or removed. Use `SettingsButton` for primary, secondary and danger actions on any page. The check reads literal class names, so a button styled only by Tailwind utilities fails too.
- `src/lib/features/settings/` has no baseline exceptions. Use `SettingsToggle` rather than a raw checkbox or switch.
- `scripts/design-baseline.json` records the remaining non-Settings control rules and runtime color literals at rollout. Each entry covers one occurrence in one file. Remove entries as you fix them. CI compares the list with the PR base or the previous push (`DESIGN_BASE`, default `HEAD` locally). An addition requires a change to this spec in the same diff. Do not regenerate the list to make CI green.

Reviewers decide whether a new primitive is needed, whether layouts are visually equivalent and what a token should be called. The check does not compare screenshots or infer intent from similar spacing.

## Current Visual Language

Cometline's v1 visual identity is:

- light-theme-first
- soft white and warm-gray surfaces
- subtle borders and shadows
- rounded cards, pills, and chrome
- muted text hierarchy
- accent glow instead of loud brand blocks
- motion-heavy but generally reduced-motion aware

The application chrome is not globally dark-theme-ready today. The terminal is intentionally independent and can use its own dark appearance presets (Cometline Dark, Dracula, Gruvbox Dark, or Solarized Dark).

## Color System

Source of truth:

- `cometline/src/app.css`

Important token families:

- app and panel surfaces: `--app-bg`, `--panel-bg`, `--shell-canvas-bg`, `--sidebar-bg`
- text hierarchy: `--text-main`, `--text-muted`, `--text-soft`
- borders: `--border-soft`
- accent and state: `--accent`, `--status-success`, `--status-error`
- overlay/chrome: `--sidebar-overlay-bg`, `--overlay-scrim`

### Hero composer appearance

The hero composer glow is a first-class appearance system, not a one-off effect.

Key files:

- `cometline/src/lib/hero-composer-appearance.ts`
- `cometline/src/routes/+layout.svelte`

Blue and Rose are built-in presets; a persisted custom preset lets the user choose the glow and focus-ring colors. They influence:

- hero composer aura and caret trail
- pane focus ring/glow
- user bubble accents
- send/stop affordances

### Sidebar semantic families

`app.css` also defines color families for:

- pinned sections
- Discord-related sections
- workspace/session grouping

## Typography

Typography is mostly system-stack and restrained.

Base family:

- `-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif`

Common scale:

- `10px` to `12px` for metadata, chips, and labels
- `13px` to `15px` for main UI text
- `16px` to `20px` for modal and page headings

Common weights:

- `600` to `650` for headings, pills, and labels
- around `450` to `500` for normal UI copy

Rule:

- Stay near the existing scale unless you are changing a whole subsystem on purpose.

## Layout Tokens

Global layout tokens live in `app.css`.

Important examples:

- `--sidebar-width`
- `--workspace-panel-width`
- `--titlebar-height`
- `--traffic-light-gutter`
- `--chat-thread-width`
- `--chat-composer-width`
- `--composer-dock-bottom`
- `--thread-scroll-gap`

Rule:

- Prefer existing layout tokens before adding literal pixel values to components.

### Responsive main-pane layout

`AppShell.svelte` names the main content container `main-pane`; `app.css` uses container queries against that pane rather than only viewport media queries. Chat thread and composer metrics therefore respond to the space actually available beside the sidebar and workspace panel. Keep new chat-surface breakpoints in this model so an open workspace panel does not produce a cramped, viewport-sized layout.

## Motion System

Cometline uses a mix of:

- CSS transitions
- CSS keyframes
- Svelte transitions
- RAF-driven bespoke animation

Global motion tokens include:

- `--ease-smooth`
- `--duration-fast`
- `--duration-medium`
- `--duration-flight`

Examples of motion-heavy components:

- `HeroComposerFrame.svelte`
- `IntroAnimation.svelte`
- `ThinkingIndicator.svelte`
- `WorkspacePanel.svelte`
- `FilePreview.svelte` / `FileEditor.svelte`
- `JobsKanbanBoard.svelte`
- `RichComposerInput.svelte`

Rule:

- Preserve reduced-motion behavior whenever adding or changing animation.

## Reusable Primitives

### Global/shared CSS

- `cometline/src/app.css`
- `cometline/src/lib/styles/chat-bubble.css`
- `cometline/src/lib/styles/fold-panel.css`
- `cometline/src/lib/styles/settings-panels.css`

### Settings primitives

- `SettingsButton.svelte`, also for action buttons on the jobs and skills pages and in job cards. Bare `secondary` and `primary` classes have no styles.
- `SettingsToggle.svelte`
- `SettingsField.svelte`
- `SettingsSearchField.svelte` for shortcut and MCP tool filters. Use `compact` for the 34px tool filter.
- `SettingsSection.svelte`
- `SettingsPersistenceHint.svelte`

### Chat/thread primitives

- `ThreadRow.svelte`
- `AssistantStack.svelte`
- `ThinkingBlock.svelte`
- `ToolFoldPanel.svelte`
- `MemoryCard.svelte`

### Composer and shell primitives

- `HeroComposerFrame.svelte`
- `Composer.svelte`
- `ComposerToolbar.svelte`
- `ContextWindowRing.svelte`
- `RichComposerInput.svelte`

### Jobs and workspace-panel surfaces

- Jobs: `JobsKanbanBoard.svelte`, `JobsKanbanColumn.svelte`, `JobCard.svelte`, `JobDetailDrawer.svelte`, `JobCreateForm.svelte`
- Files: `FileTreeBrowser.svelte`, `FilePreview.svelte`, `FileEditor.svelte`, `WorkspaceFileSurface.svelte`
- Git: `GitChangesBrowser.svelte` (Changes and Graph tabs), `GitGraphView.svelte`, and `GitDiffView.svelte` (including full-page diffs)
- Web and terminal: `WorkspaceWebSurface.svelte`, `TerminalPanel.svelte`, `TerminalInstance.svelte`

`WorkspacePanel.svelte` orchestrates surface/mode switching. Each surface owns its own DOM lifecycle and local interaction styling. File previews also surface external changes and a full-page diff instead of silently overwriting an open editor.

Rule:

- Jobs and workspace-panel UI should reuse the existing light panel/card/pill vocabulary instead of introducing a separate productivity-app visual system. Terminal theming is the intentional exception.
- Reuse these before inventing a new visual pattern in a nearby area.

## Current Consistency Gaps

These are known v1 realities, not necessarily blockers, but contributors should avoid making them worse.

### 1. Light-theme-only foundation

- The token system is not fully dual-theme.
- Syntax highlighting is explicitly light-theme oriented.

### 2. Hardcoded colors still exist

Despite the rules, some components still contain local color literals.

Examples include:

- `AssistantMarkdown.svelte`
- `RichComposerInput.svelte`
- `UpdateButton.svelte`
- `EmptyChatState.svelte`

Rule:

- Prefer replacing or consolidating hardcoded colors when touching those areas.

### 3. Token vocabulary is incomplete

Some token names are referenced with fallbacks or partial usage patterns.

Examples surfaced during the audit:

- `--accent-soft`
- `--radius-pill`
- `--border-subtle`

Rule:

- If you rely on a semantic token more than once, define it centrally instead of repeating fallbacks.

### 4. Tailwind vs semantic-class mixing is not perfectly enforced

Some components drift from `STYLING.md` guidance.

Rule:

- New work should move toward the documented model, not away from it.

### 5. Local color recipes

When two components use the same mix or fallback, move it into `app.css`. Check the existing tokens before adding one.

### 6. More routes share the same shell tokens

Current route surfaces include chat, jobs, skill drafts, settings, mini routes, workspace panel, and file preview/editor. These should share app-level tokens for surfaces, gutters, focus rings, and panel widths rather than creating route-specific duplicates.

## Recommended Workflow Before Frontend Changes

Read these first:

1. `cometline/STYLING.md`
2. `cometline/docs/FRONTEND_PATTERNS.md`
3. `cometline/src/app.css`
4. the nearest shared CSS primitive file if one exists
5. the local component you plan to change

Then ask:

- Is there already a token for this color, spacing, or motion?
- Is there already a primitive for this card, button, fold panel, or row?
- Am I mixing Tailwind and semantic CSS in a way the repo discourages?
- Will this still behave well under reduced motion and narrow widths?

## Practical Design Rules For Agents And Developers

- Preserve the existing visual language unless the task is explicitly a redesign.
- Use tokens first, component CSS second, Tailwind last.
- Keep desktop polish high: spacing, motion, and hover states matter in this app.
- Prefer extending an existing primitive over adding a new one-off style island.
- If you discover a subtle visual rule while fixing a bug, document it near the code or in the relevant guide.
