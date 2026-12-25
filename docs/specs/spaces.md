# Spaces

Status: draft, waiting for review. No product code until this file is accepted.

## Requirement

One CometMind keeps several personas present at once. Looking at one persona shows only that persona's chats, jobs, and schedules, while files, facts, wiki, skills, and MCP stay shared. The user can edit any persona, including a built-in one, and can swipe between that space's sessions. A small sidebar avatar switches space. A persona can search and read other sessions in its own space.

## Current shape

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
- factual memory: name, timezone, job, and other facts about the user

A space may remember which workspace was last in front. That is a default for a new chat. It does not hide the folder from another space.

## Separate

These records gain `persona_id`:

- sessions, and the messages already hanging off them
- jobs
- scheduled jobs
- relationship memory and work notes, such as "Cometline's split lives with Minako"
- files uploaded to one space

An upload stays on the same disk. The file record has an owner. Another space's file list does not include it. A handoff may attach that file id. The receiving space can then read that file.

Jobs and schedules still run on this machine. Ownership decides who sees the row and whose SOUL runs it.

## Persona editor

Settings can edit every space's persona, including Minako and Souma. Editable fields are the name, the avatar, and the SOUL text. Saving writes that space's own persona record. It does not change another space's record, and it does not change the Dock or menu-bar icon.

A built-in SOUL that has never been edited still resolves to the shipped file. After the user saves, that space reads the saved text. Resetting a built-in space restores the shipped name, avatar, and SOUL.

## Space control

The left sidebar shows one small avatar for the space in front. It sits on the horizontal center of the sidebar, directly above the divider at the top of the footer. The footer keeps Settings, Jobs, Skills, Gallery, Usage, and Inbox. The avatar is not a second row inside that footer.

Choosing another avatar there changes which space is in front. The window avatar and tint follow that space. The session list becomes that space's list. The Dock icon does not change. A running turn in the space you left keeps running.

## Swipe

A horizontal swipe switches the open session inside the space that is already in front. It does not switch space, create a session, move a session to another space, or change the runtime connection.

Swipe to the next session in that space's list. Swipe the other way for the previous one. A short drag does not change the session. The other sessions keep their messages and any running turn.

The same gesture is the contract for a later phone client. This work does not ship the phone app. The sidebar avatar remains the control for changing space. Swipe is not a second space switch.

## Search this space

A persona can search the titles and messages of other sessions in its own space, then read one of those sessions. The tool returns session id, title, and matching excerpts. Reading returns that session's messages.

The search does not include another space. It does not include uploads owned by another space. It does not start a run in the session it reads.

This is not a handoff. A handoff asks another space. Search only looks inside the caller's space.

## Handoff

From space A, the user can ask space B one question.

CometMind creates or continues a session in B, runs one turn with B's SOUL, and returns a card to A. The card holds B's session id and B's reply. It does not copy B's transcript into A.

Rules:

- one handoff per user turn
- B cannot hand back in that same turn
- a session already running rejects a second run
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
10. Sidebar space avatar and swipe between sessions.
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

- `TestSpaceSeesSharedFactsAndItsOwnNotes`  
  Store the fact `User timezone is Asia/Taipei` and the note `Cometline split lives with Minako` under Minako. Retrieval for Souma includes the timezone and does not include the note. Retrieval for Minako includes both.

### Files

- `TestSpaceFileListHidesAnotherSpacesUpload`  
  A file uploaded to Souma does not appear in Minako's upload list.

- `TestHandoffMakesOneOwnedFileReadable`  
  After Minako hands Souma a question with one owned file id, Souma can read that file. Souma's upload list still does not grow by one.

### Handoff

- `TestHandoffLeavesACardWithoutCopyingTheTranscript`  
  Minako asks Souma `what is 2+2`. Souma's visible reply is `4`. Minako's card contains Souma's session id and `4`. Minako's own transcript does not gain Souma's user turn.

- `TestSecondHandoffInTheSameTurnIsRefused`  
  A turn that already handed off once refuses a second handoff. The refusal names `one handoff per turn`.

- `TestHandoffCannotBounceBackInTheSameTurn`  
  Souma, running because Minako handed off, cannot create a handoff back to Minako. The refusal names `no handoff back`.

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
  The space avatar is centered in the sidebar and is the last item above the footer divider. The footer items below that divider stay Settings, Jobs, Skills, Gallery, Usage, and Inbox.

- `TestChoosingSidebarAvatarChangesSpaceOnly`  
  Choosing Souma's avatar puts Souma in front and shows Souma's session list. Minako's session count stays the same. The product icon path stays the product icon path.

- `TestSwipeMovesToTheNextSessionOnly`  
  Minako's list is `morning`, then `review`, with `morning` open. A completed swipe to the next session opens `review`. Minako stays in front. The session count stays 2. The active connection name stays unchanged.

- `TestShortSwipeDoesNotChangeSession`  
  A drag shorter than the swipe threshold leaves `morning` open.

### Search this space

- `TestSpaceSearchFindsAnotherSessionInTheSameSpace`  
  Minako has sessions `morning` and `review`. `review` contains `ship the spec`. Searching Minako's space for `ship the spec` returns `review` and that excerpt. It does not return a Souma session that contains the same words.

- `TestSpaceSearchReadReturnsThatSession`  
  Reading the `review` id returned above returns the message `ship the spec`. It does not start a run.

## Acceptance

This spec passes review when the requirement, the shared and separate lists, the handoff rules, the out-of-scope list, and the locked test names are accepted as written. Wording nits can be fixed in place. A new noun, a new store, or a test that checks a table or a private function means the spec is not accepted.
