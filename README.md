# AMP Controller MOS

Version: `3.0.0`

AMP Controller MOS is a Windows Electron app for controlling Ross Tria VTR channels over AMP and integrating with an Octopus NRCS newsroom workflow over MOS.

## Features

- Four-channel Tria AMP control for channels `A-D`.
- Manual rundown creation from Tria clip inventory.
- Clip cue, play, pause, eject, loop, channel assignment, and keyboard shortcuts.
- TSL tally listener with on-air warning support.
- Octopus MOS connection with lower/media and upper/rundown sockets.
- Newsroom mode with Octopus rundown discovery via `roReqAll`.
- Octopus-managed Newsroom playlist with Tria inventory matching and manual-like operator controls.
- Live Octopus `roReplace` renumber updates without manually reloading the rundown.
- Per-rundown loop and operator channel assignments that survive lineup switches and app restarts.
- Optional display of skipped Octopus stories as gray, fully operable rows.
- Exact TRIA clip-ID playback even when inventory names contain leading or trailing spaces.
- Single-instance startup protection that restores and focuses the running app when it is launched again.
- Advanced MOS console for raw XML inspection.
- Optional ABSMOS object workflow with placeholder creation, object catalog/content sync, item-level status, duration, and channel feedback.
- Legacy story-field mapping remains available as a rollback mode.

## Default MOS Settings

```text
mosID: ABSMOS
ncsID: OCTOPUS
Octopus IP: 192.168.10.13
Local host: 192.168.10.154
Lower/media port: 10640
Upper/rundown port: 10641
MOS version: 2.8.5
```

## Octopus MOS Object Preconditions

Before enabling `ABSMOS MOS objects` in Newsroom settings:

- Set the Octopus `READY` status meaning to `None` and give it a green foreground or background.
- Turn off `Default objAir is READY`.
- Use object Name / `objSlug` as the script clip identifier and Story Clips display value.
- Verify MOS channels `A`, `B`, `C`, and `D` exist in Octopus System Setup.
- Keep custom story fields enabled during migration. Disable them only after object-mode acceptance.

## Default Tria Settings

```text
Tria IP: 192.168.10.42
Port: 3811
Working folder: IMPORTS
```

## Development

Install dependencies:

```powershell
npm install
```

Run Electron in development mode:

```powershell
npm run electron:dev
```

Verify:

```powershell
npm run typecheck
npm test
npm run lint
npm run format:check
```

Build a portable Windows EXE:

```powershell
npm run package
```

## Version Notes

### 3.0.0

- Added persisted public VIDEO MOS objects with immutable IDs, editable TRIA clip IDs, duplicate protection, revisions, deletion tombstones, and Content Sync.
- Added item-level ABSMOS rundown rows, readiness/duration reconciliation, and CUE/PLAY/STOP/channel feedback to Octopus.
- Added ACK-correlated media and rundown delivery with bounded retries and reconnect recovery.
- Added a Newsroom mapping selector while preserving the legacy custom-field workflow.
- Thumbnail metadata is deferred until a reachable JPEG or proxy source is configured.

### 2.0.18

- Match Octopus and playlist clip names to TRIA inventory while ignoring accidental leading or trailing spaces.
- Preserve the exact inventory ID, including boundary spaces, in AMP cue and duration commands so TRIA can load the clip.

### 2.0.17

- Prevent multiple app instances from running on the same PC.
- Restore, show, and focus the existing app window when another launch is attempted.

### 2.0.16

- Apply authoritative Octopus `roReplace` snapshots and direct `roStorySend` updates so story page numbers refresh live.
- Persist Newsroom loop and operator channel assignments independently for every rundown and story.
- Added the Newsroom `Show skipped stories` setting; trailing `[SKIP]` markers are removed from display slugs and visible skipped rows are gray.

### 2.0.15

- Selecting an offline Octopus rundown now restores its cached stories locally instead of sending a new `roReq` to Octopus.

### 2.0.14

- Keep Octopus-deactivated rundowns in the rundown list as offline instead of immediately removing them.
- Added blinking red offline rundown rows, an operator-only minus remove control for offline rundowns, and a footer warning for the selected offline rundown.
- Reactivate retained offline rundowns automatically when Octopus publishes them again.

### 2.0.13

- Corrected Newsroom yellow channel-chip behavior: clicking an idle operator override now restores the latest Octopus/NRCS channel mapping instead of pushing the operator channel back to Octopus.

### 2.0.12

- Split Newsroom channel authority into Octopus `newsroomChannel`, local `operatorChannel`, derived assignment, and active-row pending state.
- Preserved operator overrides across later Octopus story updates until the operator syncs them back with ACK confirmation.
- Simplified the MOS indicator to `MOS`, turning green only after rundown-side communication is active and a rundown MOS message has been received.

### 2.0.11

- Added Story Slug display to the Newsroom operator playlist.
- Added a Newsroom `Show empty stories` setting for displaying stories without `col18` / VTR ID.
- Limited offline coloring to the clip name, ignored invalid Octopus channel mappings, and added click-to-sync for idle unsynced channel overrides.

### 2.0.10

- Added the Newsroom operator playlist layout with item, clip name, loop, cue/play, and channel columns.
- Mapped Octopus `col18` to Tria clip names, with green/red inventory status and cue/play inhibition for offline clips.
- Added session-only Newsroom loop/channel/state controls, including Octopus channel sync indicators and pending active-row channel changes.

### 2.0.9

- Added Octopus story command handling for `roStoryReplace`, `roStoryMove`, `roStoryInsert`, `roStoryDelete`, and `roStoryAppend`.
- Normalized Octopus story metadata columns and display `col17` as the Newsroom VTR mapper.

### 2.0.8

- Updated default Tria and MOS settings for the production Octopus setup.
- Removed the MOS enable setting from the UI; MOS is controlled by the connector button.

### 2.0.7

- Added MOS console filters for heartbeat visibility and RX/TX direction.
- Removed the duplicate floating close button from the MOS console.

### 2.0.6

- Added dynamic MOS rundown event handling for selected Newsroom playlists.
- Applied incoming rundown rename, delete, story insert, replace, move, delete, and swap events to the read-only playlist view.

### 2.0.5

- Cleaned the repository for public GitHub publishing.
- Removed local reference archives, generated output, and workspace-only files.
- Replaced verbose internal notes with concise project documentation.

### 2.0.4

- Added project handoff documentation during MOS integration work.

### 2.0.3

- Added Manual/Newsroom mode switching.
- Added Octopus rundown discovery and read-only story display.
- Added `roReqAll`, `roReq`, `roListAll`, and `roList` parsing flow.

### 2.0.2

- Integrated isolated MOS infrastructure into the updated app base.
- Added MOS settings, status, IPC, and Advanced MOS Console.
- Added MOS XML parsing, heartbeat replies, machine info replies, and rundown ACK handling.

### 2.0.0

- Started Octopus MOS integration planning and infrastructure work.
