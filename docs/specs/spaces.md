# Spaces

Status: implementation contract for desktop persona spaces.

## Requirement

One CometMind keeps several personas present at once. Looking at one persona shows only that persona's chats, uploads, jobs, schedules, and memories, while workspace files, wiki, skills, and MCP stay shared. The user can edit any persona, including a built-in one, and switch spaces by swiping the sidebar or choosing a persona from its avatar. A persona can search and read other sessions in its own space.

## Before spaces

One desktop setting, `app.personaId`, chooses one SOUL file for the whole runtime. Sessions, jobs, and schedules have no persona. Memories are global. Settings can edit a custom persona, but a built-in persona's name, avatar, and SOUL are not editable there. The Dock and menu-bar icons already stay on the product mark when the persona changes. That behavior stays. The sidebar has no space avatar above the footer divider. Swipe does not switch the open session. A session cannot search another session in the same space.

## Assumption that fails

The app assumed one person is wearing the runtime. A second person cannot stay present, because switching the setting replaces the only voice and does not change which chats you see.

## Day-one shape

A space is not a new service. It is the existing persona id stamped on the records that already belong to a person.

`why`: session, job, schedule, and memory already store the work. A Space service would only wrap those lists. The new fact those records cannot store today is which persona owns them.

No chat room. No per-persona process. No vault. No private screen. No second Dock icon. The existing product-icon rule stays: switching space changes the window avatar and tint, not `applyProductIcon`.

## Two layers

| Layer | Owns | Does not own |
| --- | --- | --- |
| Desktop shell | Which space is in front, the small sidebar avatar that changes it, that space's window avatar and tint, SOUL path, the settings editor, and the swipe that changes only the open session | Sessions, jobs, memories, files, and the Dock icon |
| CometMind | Records stamped with `persona_id`, and the rule for a handoff | Window chrome and Dock icon |

The value that crosses the boundary is `persona_id`. The shell sends it. CometMind stores it and filters by it. The shell does not query another space's rows on its own.

## Shared

These stay one store for the whole runtime:

- workspace folders and the files inside them
- installed tools
- wiki
- skills, including a skill saved by any space, still behind the existing promote step
- MCP servers and their credentials
- provider credentials

A space may remember which workspace was last in front. That is a default for a new chat. It does not hide the folder from another space.

## Separate

These records gain `persona_id`:

- sessions, and the messages already hanging off them
- jobs
- scheduled jobs
- memories of every kind, including facts, preferences, project knowledge, notes, and task outcomes
- files uploaded to one space

An upload stays on the same disk. The file record has an owner. Another space's file list does not include it. A handoff may attach that file id. The receiving space can then read that file.

Jobs and schedules still run on this machine. Ownership decides who sees the row and whose SOUL runs it.

## Persona editor

Settings can edit every space's persona, including Minako and Souma. Editable fields are the name, the avatar, and the SOUL text. Saving writes that space's own persona record. It does not change another space's record, and it does not change the Dock or menu-bar icon.

A built-in SOUL that has never been edited still resolves to the shipped file. After the user saves, that space reads the saved text. Resetting a built-in space restores the shipped name, avatar, and SOUL.

## Space control

The left sidebar lists every space avatar on one centered row, directly above the divider at the top of the footer. The footer keeps Settings, Jobs, Skills, Gallery, Usage, and Inbox. The active avatar is 16px and fully opaque. The others stay 14px and translucent. Each space keeps its own hero composer glow. The window tint follows that glow. Souma starts on the blue preset.

Choosing another avatar there changes which space is in front. The window avatar and tint follow that space. The session list becomes that space's list. The chat pane opens that space's conversation in the same switch. The Dock icon does not change. A running turn in the space you left keeps running.

## Swipe

Only horizontal scrolling in the sidebar switches spaces. The chat pane keeps its own scroll and zoom interactions. The active page follows the system scroll delta: as content moves left the next space enters from the right, and vice versa. The header and footer stay fixed. The incoming page uses the same grouped list as the current page.

A short drag or reversal settles back without changing the route or settings. Momentum from a single gesture cannot skip a second space. At an edge the list resists and returns. Reduced motion skips the animated settle.

Swiping, clicking and keyboard selection share one destination: open that space's last visited conversation if it still exists; otherwise open the most recently updated visible conversation, regardless of pins. An empty space shows an editable composer and creates a session only on first send. Switching preserves drafts and background turns and does not change the connection.

## Search this space

A persona knows the people on this runtime by name and id, and can search the titles and messages of other sessions in its own space, then read one of those sessions. Search returns session id, title, and matching excerpts. A search scoped to one chat returns matching message offsets. Reading is paged: it returns one window of that session's messages, not the whole transcript. Replies to the user use names and chat titles.

The search does not include another space. It does not include uploads owned by another space. It does not start a run in the session it reads.

This is not a handoff. A handoff asks another space. Search only looks inside the caller's space.

## Handoff

From space A, a persona can ask space B, and B can ask back in that same user turn.

CometMind creates or continues a session in B, runs one turn with B's SOUL, and returns a card to A. The card holds B's session id and B's reply. It does not copy B's transcript into A. If B asks back into a chat that is already waiting on this handoff, that chat answers inside the open run, then continues the original turn.

Rules:

- a user turn may hand off more than once, including asking back
- one user turn allows at most 6 handoffs
- a session already running rejects a second run unless it is the waiting chat on this handoff chain
- a handoff stays on this runtime

## Out of scope

- a shared chat room
- an iOS app. The swipe rule above is the contract a later phone client must follow
- switching the shell between local and remote runtimes
- per-space browser windows, screenshots of another space, or a password vault
- changing the Dock or menu-bar icon. This already does not happen, and this work must not make it happen
- merging two runtimes' histories

## Seams

Tests call these public behaviors. They do not query tables, count internal calls, or assert SQL.

1. Session list for a space.
2. Create session in a space.
3. Job list for a space.
4. Schedule list for a space.
5. Memory retrieval for a space.
6. File list for a space.
7. Handoff from one space to another.
8. Active-session run lock.
9. Persona editor save and reset.
10. Sidebar space avatar, swipe between spaces and restore recent conversation.
11. Search and read sessions in the caller's space.

## Locked tests

Each name is one later TDD slice. The expected value is the literal in the test, not a value recomputed by the implementation. Write one failing test, then only enough code to pass it. Do not write the whole list first.

### Sessions

- `TestSpaceSessionListHidesAnotherSpacesChat`  
  Given a Minako session titled `morning` and a Souma session titled `review`, listing Minako returns only `morning`.

- `TestCreateSessionStaysInTheRequestedSpace`  
  Creating a session while Souma is requested returns a session whose space is Souma. Listing Minako does not include it.

- `TestExistingSessionsRemainVisibleWithoutASpaceStamp`  
  A session created before spaces exist is listed for the default space, Minako. It is not dropped.

### Jobs and schedules

- `TestSpaceJobListHidesAnotherSpacesJob`  
  A job created in Souma's space does not appear in Minako's job list.

- `TestSpaceScheduleListHidesAnotherSpacesSchedule`  
  A schedule created in Souma's space does not appear in Minako's schedule list.

### Memory

- `TestSpaceSeesOnlyItsOwnMemories`  
  Store the fact `User timezone is Asia/Taipei` and the note `Cometline split lives with Minako` under Minako. Retrieval for Souma includes neither. Retrieval for Minako includes both.

### Files

- `TestSpaceFileListHidesAnotherSpacesUpload`  
  A file uploaded to Souma does not appear in Minako's upload list.

- `TestHandoffMakesOneOwnedFileReadable`  
  After Minako hands Souma a question with one owned file id, Souma can read that file. Souma's upload list still does not grow by one.

### Handoff

- `TestHandoffLeavesACardWithoutCopyingTheTranscript`  
  Minako asks Souma `what is 2+2`. Souma's visible reply is `4`. Minako's card contains Souma's session id and `4`. Minako's own transcript does not gain Souma's user turn.

- `TestSecondHandoffInTheSameTurnSucceeds`  
  A turn that already handed off once can hand off again. The second card still contains the target session id and reply.

- `TestHandoffCanAskBackInTheSameTurn`  
  Minako asks Souma `what is 2+2`. Souma asks Minako `why`. Minako answers `because`. Souma's card returns that result, and Minako's original turn still replies to the user.

- `TestBusySessionRefusesASecondRun`  
  A session that already has an active run rejects another run. The rejection names `session busy`.

### Persona editor

- `TestEditingBuiltinPersonaDoesNotChangeAnotherSpace`  
  Saving Souma's name as `Ren` leaves Minako's name `Minako`. Souma's saved name is `Ren`.

- `TestResetBuiltinPersonaRestoresShippedSoul`  
  After Souma's SOUL is saved as `custom line`, resetting Souma makes the read SOUL equal the shipped Souma text, not `custom line`.

- `TestPersonaSaveDoesNotChangeProductIcon`  
  Saving a persona while Souma is in front still resolves the Dock and tray images to the product icon paths, not to Souma's avatar.

### Swipe

- `TestSidebarAvatarSitsAboveTheFooterDivider`  
  Every space avatar is listed on one centered row above the footer divider. The active avatar is selected. The footer items below that divider stay Settings, Jobs, Skills, Gallery, Usage, and Inbox.

- `TestChoosingSidebarAvatarChangesSpaceOnly`  
  Choosing Souma's avatar puts Souma in front and shows Souma's session list. Minako's session count stays the same. The product icon path stays the product icon path.

- `TestSidebarSwipeRestoresRecentSession`
  With Minako's `morning` open, swipe to Souma. Souma's last visited `review` opens even if a different chat is pinned. Swipe back to restore `morning`. The session count and connection stay unchanged.

- `TestShortSwipeDoesNotChangeSession`  
  A drag shorter than the swipe threshold leaves `morning` open.

### Search this space

- `TestSpaceSearchFindsAnotherSessionInTheSameSpace`  
  Minako has sessions `morning` and `review`. `review` contains `ship the spec`. Searching Minako's space for `ship the spec` returns `review` and that excerpt. It does not return a Souma session that contains the same words.

- `TestSpaceSearchReadReturnsThatSession`  
  Reading the `review` id returned above returns the message `ship the spec`. It does not start a run.

## Acceptance

Verify the behaviors above through public APIs and the desktop UI. Test both swipe directions, reversals and momentum on a macOS trackpad.
