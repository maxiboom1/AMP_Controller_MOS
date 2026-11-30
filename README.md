# AMP Controller MOS

Version: `4.0.0`

AMP Controller MOS is a Windows Electron app for controlling Ross Tria VTR channels over AMP and integrating with an Octopus NRCS newsroom workflow over MOS.

## Features

- Four-channel Tria AMP control for channels `A-D`.
- Asynchronous openGear inventory updates with automatic AMP fallback.
- Incremental inventory and rundown updates, cached durations, and independent player timecode displays.
- Manual rundown creation from Tria clip inventory.
- Clip cue, play, pause, eject, loop, channel assignment, and keyboard shortcuts.
- TSL tally listener with on-air warning support.
- Octopus MOS connection with lower/media and upper/rundown sockets.
- Newsroom mode with Octopus rundown discovery via `roReqAll`.
- Read-only Octopus Newsroom rundown/story browsing, selection, and live updates.
- Live Octopus `roReplace` renumber updates without manually reloading the rundown.
- Controller-owned A-D assignments, loop preferences, and shortcuts for Manual playlists.
- Optional display of skipped Octopus stories as gray rows.
- Exact TRIA clip-ID playback even when inventory names contain leading or trailing spaces.
- Single-instance startup protection that restores and focuses the running app when it is launched again.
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
AMP TCP port: 3811
openGear TCP port: 5254 (fixed; uses the same Tria IP)
Working folder: IMPORTS
```

## Inventory and connections

The Tria Connect/Disconnect button controls both AMP and openGear, including when only one protocol connects. AMP supplies transport, loaded IDs, timecodes and targeted duration queries. openGear supplies authoritative repeat-mode feedback and inventory through `explorer.raw_clip_list` after a full initialization handshake. The preserved 2.1.3 implementation retains exact AMP clip IDs, including spaces. openGear reconnects automatically; if AMP channels disconnect, use Disconnect followed by Connect to reconnect those channels.

The OpenGear footer indicator is yellow while connecting/initializing, green after a complete valid list, red while unavailable/reconnecting, and neutral after intentional disconnection. Its tooltip shows the endpoint and last successful inventory update. If openGear is unavailable, the footer says **OpenGear unavailable; using AMP inventory every 30 seconds.** Recovery clears the warning only after a valid complete inventory arrives.

Internal defaults are fixed; no source selector or inventory timing controls are exposed:

| Behavior                              | Interval                                                 |
| ------------------------------------- | -------------------------------------------------------- |
| Initial valid inventory deadline      | 5 seconds                                                |
| Reconnect delay                       | 5 seconds                                                |
| Connection silence deadline           | 15 seconds                                               |
| Complete verification read            | Every 30 seconds                                         |
| Verification response deadline        | 5 seconds                                                |
| AMP fallback enumeration on channel A | Immediately, then every 30 seconds; no overlapping scans |

The last valid inventory is cached in memory per server and folder and survives reconnects to the same target. A failed, malformed or incomplete scan never clears it. If a source is unavailable, the list is marked cached/stale. A valid empty folder does clear the inventory. Renames appear as removal/addition; Newsroom stories and selection remain independent of clip inventory; manual playlist preferences retain their meaning.

Use **Refresh inventory** in Manual mode to request a complete list from the available provider and revalidate durations. The separate Octopus refresh still requests Octopus rundowns. Duration queries use AMP and are cached/deduplicated; openGear does not provide clip durations in the raw list. ID-change polling has been removed, and legacy inventory timing values are ignored.

## Loop state and operator feedback

Manual playlist rows display their saved loop preference while idle for the next cue. A cued/playing clip displays its channel's actual repeat state. The channel button and active inline buttons send AMP Loop On/Off; an idle row only saves its preference, never changing a different clip on its assigned channel. Inline icons, menu actions and keyboard shortcuts share this behavior.

OpenGear channel feedback takes precedence over AMP status. Explorer changes update channel and active-row displays, without overwriting saved row preferences. Tooltips identify Off, Loop, Loop To, Ping-Pong, Ping-Pong To or unknown state and its source. Player-panel loop buttons show a pending outline while commands await confirmation. Inline loop buttons report pending state through their tooltip and accessibility attributes, without a yellow border. An ACK alone is not success. Confirmation times out after two seconds. Cue-time preferences are applied after the matching loaded ID and Busy clearance, using the latest choice; obsolete work is cancelled on another cue/eject/disconnection and unconfirmed loads expire after five seconds.

Real inventory additions/removals appear in the status line. Bulk changes show counts and affected paths in a tooltip. Initial/folder loads show the inventory count; identical scans and duration updates stay quiet. Renames remain removal/addition because the raw list provides no stable clip identifier. Active warning/error messages take precedence.

Footer indicators are ordered **OpenGear, MOS, AMP, TSL**. Settings uses the same compact indicators for its four MOS endpoints. The main-window MOS control manages the connection; the duplicate settings control has been removed. Checkboxes occupy individual rows, and shortcut bindings use 120 px input-first rows.

Inline loop indicators hold their last settled state while a command is pending, then update once feedback has stayed unchanged for 600 ms. This suppresses transient cue/feedback flicker in Manual rows. Inline icons remain visually steady during cue confirmation; their green keyboard-focus outline is retained. Idle preferences and player-panel feedback remain immediate; clicks and shortcuts always use the latest actual feedback. Changing a row's clip or channel cancels its old display timer.

## Logging

Existing daily JSON-line files remain in the application's `userData/logs` directory; open them from Settings. The existing Normal/Debug setting takes effect immediately without reconnecting openGear.

- **Normal:** openGear entries contain only timestamp, severity and event name, such as `opengear.connected`, `opengear.inventory.received`, `opengear.fallback.started` and `opengear.recovered`.
- **Debug:** entries also include complete raw TX/RX, binary wire frames encoded as base64, and decoded JSON. Ignored openGear transport/timecode messages are retained only as raw Debug traffic.

Writes are buffered, ordered and asynchronous; shutdown flushes pending records. Logging does not publish UI updates. [Architecture and validation](Documents/releases/2.1.0.md) describes cache, IPC and rendering behavior.

## Development

Install dependencies:

```powershell
npm install
```

Run Electron in development mode:

```powershell
npm run electron:dev
```

Development startup transpiles main/preload files under `.tools/dev-runtime` and serves the renderer with Vite; it does not require a production build. To isolate validation settings from the normal installation, set `TRIA_DEV_USER_DATA` to a separate local directory before starting.

Verify:

```powershell
npm run typecheck
npm test
npm run lint
npm run format:check
```

Build Windows x64 unpacked (the complete folder must remain together):

```powershell
npm run build
npx electron-builder --win --x64 --dir
```

Output: `release/win-unpacked/Tria AMP Controller.exe`.

Build a portable Windows EXE:

```powershell
npm run package
```

## Newsroom baseline

Version 4.0.0 starts directly from **2.1.3 (969c428)** on branch **version-4.0.0**. It removes the old Octopus custom-column workflow while retaining the 2.1.3 AMP/OGP, repeat confirmation, incremental rendering, Manual playlist and tally foundation. The 3.1.0 MOS-object implementation remains on its existing branch for the next checkpoint.

Newsroom shows story numbers and titles, selection, skipped-story filtering and live rundown edits. It does not derive clip IDs from story titles or custom columns, route stories to channels, or provide story cue/play/loop controls. Manual playlist A-D assignments, shortcuts and channel transport controls remain available. MOS-object creation/catalog/playback integration is deferred until this baseline is reviewed.

Retired configuration and operator overrides are archived before removal, preserving Manual playlists, DEV connection settings and other stored state. See [Newsroom baseline operation and architecture](docs/newsroom-baseline.md).

## Changelog

### 4.0.0 — 2026-11-30

- Rebased the new development branch on the last 2.x release, 2.1.3 (969c428), preserving its AMP/OGP and repeat-confirmation foundation.
- Removed custom-column extraction, col17/col18 routing and filtering, clip-name derivation, Octopus channel authority/overrides, channel writeback and sync timers, retired IPC/types/settings, and legacy Newsroom playback controls.
- Retained MOS sockets, heartbeat handling, rundown discovery, live story edits, offline caches and a read-only story list. Manual operator A-D assignments and transport controls remain intact.
- Archive the retired empty-story filter and per-story operator state before removing their active fields; preserve settings, Manual playlists and unrelated runtime data.
- Validation: 143 offline tests, type checking, lint, formatting, rendered Manual-loop/read-only Newsroom checks, and Windows x64 unpacked packaging. Hardware playback and production configuration changes are outside this checkpoint.
- Breaking change: column-driven Newsroom playback is retired. The 3.1.0 MOS-object mechanism is a separate next checkpoint.

### 2.1.3

- Remove the temporary yellow pending border from Manual and Newsroom inline loop buttons during cue/loop confirmation.
- Retain the 600 ms display debounce, pending tooltips/accessibility state, green keyboard-focus outline and player-panel pending indication.
- See [2.1.3 release notes](Documents/releases/2.1.3.md) for validation and unpacked build details.

### 2.1.2

- Debounce inline loop feedback for 600 ms after it settles, holding the previous display during pending commands.
- Preserve immediate command handling, pending indications, idle preferences and player-panel feedback.
- Cancel obsolete display updates when a row's clip/channel changes or the row is removed.
- See [2.1.2 release notes](Documents/releases/2.1.2.md) for validation details.

### 2.1.1

- Fix AMP loop-status decoding, send inline live loop commands and follow authoritative openGear repeat feedback.
- Separate persisted loop preferences from active displays; add pending confirmations and generation-guarded cue handling.
- Announce real inventory changes without repeating unchanged scans or guessing renames.
- Unify footer/settings indicators, simplify Newsroom controls and align checkbox/shortcut rows.
- See [2.1.1 release notes](Documents/releases/2.1.1.md) for implementation and validation details.

### 2.1.0

- Use openGear for inventory with automatic 30-second AMP fallback and recovery after a validated full list.
- Remove application AMP ID-change polling and both inventory timing settings.
- Replace routine full snapshot broadcasts with revisioned, keyed collection patches; mutation IPC calls return acknowledgements.
- Preserve unchanged row objects, cache newsroom derivations, add a Manual selection action, and confine timecode smoothing to players.
- Add OpenGear connection feedback, stale inventory status, Newsroom Tria refresh, and Normal/Debug openGear logging with buffered file writes.
- Keep AMP transport, targeted duration requests and existing on-air protections.
- Document [optional deferred AMP experiments](Documents/amp_tests/README.md). These are independent of this release and run only when separately requested.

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
