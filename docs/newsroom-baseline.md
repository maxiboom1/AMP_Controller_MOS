# Newsroom baseline

This document records the historical **4.0.0** cleanup checkpoint. For the current
4.1.0 object-based controls and protocol contract, see
[MOS object message flow](mos-object-message-flow.md). Column-derived behavior
described as removed below remains removed.

Version 4.0.0 is the cleanup checkpoint built directly on 2.1.3 (`969c428`). The
existing 3.1.0 branch is retained as the reference for later MOS-object integration.

## Operator behavior

Manual playlists retain clip inventory, exact Tria IDs, A-D assignments, keyboard
shortcuts, cue/play, loop preferences, authoritative repeat feedback, pending-command
confirmation, timecode displays, tally and on-air protection.

Newsroom displays the selected Octopus rundown's story numbers and titles. Click
a story or use the up/down arrows to select it. Show skipped stories remains an
independent setting. All stories are eligible regardless of custom-column content;
there is no empty-VTR-ID filter. Live edits and renumbering update the list, and
offline rundowns can be restored from the existing session cache.

The story list is read-only: there are no story clip, channel, loop, cue/play or
channel-sync controls. Cue, play, loop and assignment shortcut keys do nothing in
Newsroom. The player panels retain their independent direct transport controls.

MOS connection management, heartbeat replies, `roReqAll`, `roReq`, rundown event
handling and protocol acknowledgements remain available. This checkpoint does not
implement the 3.1.0 object catalog or `mosObjCreate` workflow.

## Architecture and interfaces

The MOS parser retains basic story identity, title, number, skipped state and opaque
raw payload for protocol diagnostics. It does not interpret custom columns, story
titles or cached legacy fields as media identifiers or routing instructions.

Newsroom rows contain only `storyID`, `storySlug`, `item` (story number), and
`skipped`. Selection and keyed incremental updates retain the 2.1.3 update contract.
They do not depend on inventory presence, duration, loaded clips or transport state.

The old story-playback, loop, assignment and sync IPC/API methods are removed from
the controller, main-process handlers and preload bridge. The channel-writeback XML
builder, pending acknowledgements, timeouts and operator-override model are removed.
Incoming `roStoryReplace` and other rundown edits remain supported.

The Tria AMP/OGP clients, LoopController, inventory/repeat protocol modules, snapshot
patch machinery and Manual playback UI are preserved from 2.1.3. The generic inventory
lookup remains for exact Manual cue/duration IDs, with no Octopus story matching.

## Stored data and deployment

On first startup with retired fields present, storage appends a record to
`retiredOctopusWorkflow` in the existing `tria-controller.json`. It records the
original `settings.showEmptyStories` and `newsroomOperatorState` values with an
archive timestamp **before** removing those active fields. An archive-write failure
leaves the original fields intact. Normal subsequent startups do not append duplicates.

The archive is retained for reference and is never used for channel routing or
translated into future MOS-object assignments. Existing Manual playlists, selected
items, DEV MOS connection settings and unrelated top-level data, including any saved
3.x object catalog, remain preserved. Back up the complete application user-data
folder before replacing the runnable build.

Saved connection settings take precedence over the unchanged 2.1.3 repository
defaults. This cleanup requires no Octopus or Tria server configuration changes.
The current unpacked build belongs in `release/win-unpacked/`; keep the complete
folder together and replace older generated program files only after validation.

## Verification and next checkpoint

Offline tests cover column/title independence, story updates and selection, skipped
filtering, read-only rendering and keyboard behavior, absence of legacy IPC routes,
archive ordering/idempotence/failure, saved-data preservation, and the retained
inventory, loop, transport, Manual assignment, tally and MOS rundown behaviors.

Validation for this checkpoint does not cue/play/eject hardware or change production
configuration. After review, the next checkpoint will adapt the 3.1.0 MOS-object
creation/catalog/readiness and per-item workflow to this preserved 2.1.3 foundation.
