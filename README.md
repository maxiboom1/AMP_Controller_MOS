# AMP Controller MOS

Version: `2.0.22`

AMP Controller MOS is a Windows Electron app for controlling Ross Tria VTR channels over AMP and integrating with an Octopus NRCS newsroom workflow over MOS.

## Features

- Four-channel Tria AMP control for channels `A-D`.
- Manual rundown creation from Tria clip inventory.
- Clip cue, play, pause, eject, loop, channel assignment, and keyboard shortcuts.
- TSL tally listener with on-air warning support.
- Octopus MOS connection with lower/media and upper/rundown sockets.
- Newsroom mode with Octopus rundown discovery via `roReqAll`.
- Octopus-managed Newsroom playlist with Tria inventory matching and manual-like operator controls.
- Advanced MOS console for raw XML inspection.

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

### 2.0.22

- Experimental `col19` write-back now waits for a complete direct `roStorySend` and preserves its ordered story body while changing only `VTR_STATUS`.
- Octopus `roAck` responses now distinguish ACK from NACK; rejected or timed-out status writes remain failed and do not retry continuously unless the source story changes.
- Channel-sync NACKs no longer clear the operator override.

### 2.0.21

- Experimental `col19` write-back now converts `roList` story `<item>` entries into `roReqStoryAction` `<storyBody><storyItem>...</storyItem></storyBody>` when no full `storyBody` was received.

### 2.0.20

- Fixed `roStorySend` handling to cache Octopus direct story payloads, allowing experimental `col19` updates to preserve the full story body and metadata from NCS.

### 2.0.19

- Removed non-schema `password` attribute from experimental `roReqStoryAction`; write-back now sends only `username="octopus"` with `leaseLock="2"`.

### 2.0.18

- `col19` write-back test now ignores stories without `col18` / VTR ID.
- Experimental `roReqStoryAction` sends Octopus test username `octopus`.

### 2.0.17

- Experimental `col19` write test now sends `roReqStoryAction` from list-only story metadata.
- Synthesizes empty `<storyBody/>` when Octopus has not sent a full `roStorySend`, specifically to verify whether Octopus merges metadata, overwrites story content, or ignores/NACKs the request.

### 2.0.16

- Experimental test branch for Octopus `col19` / `VTR_STATUS` feedback.
- Derived Newsroom story status as `READY` when `col18` matches online Tria inventory and `NOT_READY` otherwise.
- Added queued MOS `roReqStoryAction operation="UPDATE"` status writes for validating whether Octopus accepts custom story field updates.
- Avoids full-rundown `roReq` fetches before writes; MOS 2.8.5 has no normal socket request for one specific story, and Octopus MOSAgent documentation says `roReqStoryAction` is not accepted by MOSAgent.
- Refuses to synthesize empty `<storyBody/>`; writes are only attempted when a fetched/sent story payload already includes `storyBody`, so list-only story metadata cannot overwrite story content.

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
