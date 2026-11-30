# AMP Controller MOS

Version: `3.1.0`

AMP Controller MOS is a Windows Electron app for controlling Ross Tria VTR channels over AMP and integrating with an Octopus NRCS newsroom workflow over MOS.

## Features

- Four-channel Tria AMP control for channels `A-D`.
- OGP/openGear clip inventory on TCP 5254 with validated full lists, live updates, reconnects, stale-cache protection, and AMP fallback.
- Manual rundown creation from Tria clip inventory.
- Clip cue, play, pause, eject, loop, channel assignment, and keyboard shortcuts.
- TSL tally listener with on-air warning support.
- Octopus MOS connection with lower/media and upper/rundown sockets.
- Newsroom mode with Octopus rundown discovery via `roReqAll`.
- Octopus-managed Newsroom playlist with Tria inventory matching and manual-like operator controls.
- Live Octopus `roReplace` renumber updates without manually reloading the rundown.
- Per-item loop and controller-owned channel assignments that survive lineup switches and app restarts.
- Optional display of skipped Octopus stories as gray, fully operable rows.
- Exact TRIA clip-ID playback even when inventory names contain leading or trailing spaces.
- Single-instance startup protection that restores and focuses the running app when it is launched again.
- Advanced MOS console for raw XML inspection.
- Object-only workflow for the configured MOS device (including DEV), with placeholder creation, object catalog/content sync, item-level status, duration, and channel feedback.
- Independent runtime control for duplicated stories and reused MOS objects.
- Immediate MOS-object readiness from the complete TRIA inventory, with prioritized duration lookup when needed.
- Crash-safe Octopus object create/update/delete receipts and acknowledged deletion compaction.
- Background status reconciliation for every MOS-active rundown while the UI displays one selected rundown.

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

Before using the ABSMOS device:

- Set every ABSMOS status meaning, especially `PLAY`, to `None`. This keeps feedback visible without advancing or graying the rundown.
- Give `READY` a green foreground or background and configure the other colors as required.
- Turn off `Default objAir is READY`.
- Use object Name / `objSlug` as the script clip identifier and Story Clips display value.
- Verify MOS channels `A`, `B`, `C`, and `D` exist in Octopus System Setup.

See [Object-only MOS message flow](docs/mos-object-message-flow.md) for the creation, rundown, feedback, duplication, persistence, and deferred Media-list behavior.
See [Octopus configuration](docs/octopus-configuration-3.0.5.md) for the required device settings and operator workflow.
The authenticated portal is available offline at [docs/octopus-portal/INDEX.md](docs/octopus-portal/INDEX.md).
Current protocol questions for the Octopus team are recorded in [Questions to Octopus](docs/questions-to-octopus.md).

## Default Tria Settings

```text
Tria IP: 192.168.10.42
Port: 3811
Working folder: IMPORTS
OGP inventory port: 5254 (automatic, same Tria IP)
```

See [Tria AMP configuration and inventory diagnosis](docs/tria-amp-configuration.md) for the server-side RS422 options, Ross/Sony folder format, OGP inventory lifecycle, and the earlier AMP-only inventory diagnosis.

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

Refresh and verify the local Octopus documentation mirror without storing credentials:

```powershell
$env:OCTOPUS_DOCS_URL='http://your-octopus-host/docs/'
$env:OCTOPUS_DOCS_USER='your-user'
$env:OCTOPUS_DOCS_PASSWORD='your-password'
npm run docs:mirror
npm run docs:check
```

## Changelog

### 3.1.0 — 2026-11-30

- Restores the 2.1.3 OGP/openGear protocol modules within the current 3.x MOS workflow. Inventory comes from the validated full `explorer.raw_clip_list` on TCP 5254; AMP 3811 continues transport, timecodes, and duration lookup.
- Adds OGP initialization, partial-update full reads, compressed/fragmented frames, bounded decoding, 30-second full verification, timeout/reconnect handling, and AMP fallback. Cached clips remain stale during failure; an empty AMP fallback cannot erase a previously populated OGP baseline. A validated full OGP list can confirm removals.
- Preserves exact Tria clip IDs and existing MOS DEV configuration, catalog, rundown ownership, and duration-based readiness. The inventory header identifies OGP/AMP and stale data; AMP/OGP logging follows the AMP selector.
- Uses OGP repeat feedback for the matching loaded clip, retaining AMP playback/status handling. Connecting no longer automatically ejects channel media.
- Compatible feature release (minor version): existing saved settings remain valid; OGP uses the configured Tria IP and fixed port 5254. No Tria or Octopus configuration change is required.
- Validation: 143 tests, type checking, lint, formatting, and Windows x64 unpacked packaging. A metadata-only live OGP session returned 48 TEST clips on initialization and again at the 30-second full refresh, without errors or reconnects. Live playback was not exercised.

### 3.0.6 — 2026-11-30

- Documentation follow-up: added the Tria AMP setup reference and recorded the inventory discrepancy on the DEV Tria: AMP reported an empty folder while read-only openGear returned 48 clips in TEST. The 3.x branch does not include the earlier 2.x openGear inventory integration; no server setting or controller code changed in this investigation.
- Configuration/documentation follow-up: the Octopus pencil menu requires **Script Config -> Advanced -> Using plugin-less MOS create**. Enabled the administrator-controlled option and verified **Create on DEV** opens the native DEV dialog in MOS-TEST. No controller code/version change was needed.
- Uses the configured MOS ID when parsing full rundowns, story edits, element actions, and background rundown caches. DEV items now reach the Newsroom playlist while items belonging to other devices remain excluded.
- Documents heartbeat replies and MOS Debug logging for diagnosing Octopus placeholder creation. A live DEV test completed the `mosObjCreate` → ACK → `mosObj` → ACK exchange after heartbeat replies were enabled.
- Validation: 121 tests, type checking, lint, formatting, the 399-file documentation mirror, and Windows x64 unpacked packaging passed. Live MOS-TEST attachment produced a visible DEV row and acknowledged NOT READY feedback. Production playback was not exercised.

### 3.0.5

- Sends an explicit empty `<itemChannel/>` when a Newsroom item is unassigned in the controller, allowing Octopus to clear its previously displayed A-D channel.
- Reasserts both assigned and explicitly cleared channel state after full rundown refreshes and reconnect recovery.

### 3.0.4

- Supports Octopus `roStorySend` updates that place MOS items in `storyBody.storyItem`, including singleton and repeated item forms.
- Merges partial story sends without erasing existing MOS-item runtime, channel, or loop state when item data is omitted.
- Displays each Off/Normal/Debug logging selector as one horizontal row of three buttons.

### 3.0.3

- Accepts the real Octopus `mosReqObjAction` attribute form (`operation="UPDATE|DELETE"` and `objID="..."`) while retaining child-element parsing.
- Keeps object validation NACKs separate from connection health so rejected edits do not turn the MOS connector red or require reconnecting.
- Adds durable MOS ACK/NACK, object publication, and ITEM-status XML logging.
- Adds independent Off/Normal/Debug levels for application, AMP, and MOS logging. Use Application Off and AMP Off with MOS Debug for MOS-only diagnostics.
- Keeps the configured five-second inventory refresh behavior unchanged.

### 3.0.2

- Decoupled MOS object readiness from the selected rundown and made full TRIA inventory snapshots authoritative only after loading completes.
- Creates objects as READY with converted duration when cached media data is complete; otherwise prioritizes duration lookup and publishes the later READY update.
- Added atomic media-state persistence for active objects, pending deletion tombstones, and 30-day idempotency receipts.
- Compacts deleted objects only after Octopus acknowledges `mosObj DELETED`, while Content Sync continues to return active Octopus-created objects only.
- Reconciles ITEM feedback for every active rundown and warns when a story contains more than one ABSMOS object.
- Removed the remaining Octopus/local channel comparison indicator; controller A-D assignment is the sole channel authority.
- Added a reproducible authenticated mirror of the complete Octopus documentation portal with offline links, manifest hashes, integrity checking, and local serving.

### 3.0.1

- Removed the legacy `col17`/`col18` custom-field workflow and its mapping mode, empty-story option, channel-sync IPC, timers, and UI.
- Made ABSMOS MOS objects the only Newsroom integration and kept each `(roID, storyID, itemID, objID)` runtime independent.
- Made the controller authoritative for channels and fixed playback ownership for duplicated stories and reused objects.
- Limited outbound rundown feedback to ITEM-level `roElementStat`; the app does not originate story, rundown, or on-air progression messages.
- Migrated only 3.0.0 `mos-object:` preferences to the new item-state store while preserving the MOS object catalog.
- Kept Content Sync limited to active persisted Octopus-created objects; publishing the complete TRIA inventory remains deferred.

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
