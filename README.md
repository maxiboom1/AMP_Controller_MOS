# AMP Controller MOS

Version: `4.5.5`

AMP Controller MOS is a Windows Electron app for controlling Ross Tria VTR channels over AMP and integrating with an Octopus NRCS newsroom workflow over MOS.

## Features

- Four-channel Tria AMP control for channels `A-D`.
- Asynchronous openGear inventory updates with automatic AMP fallback.
- Incremental inventory and rundown updates, cached durations, and independent player timecode displays.
- OGP stop-and-seek sliders with local drag preview and stopped-position confirmation.
- Session-only channel Gang Play, independent channel Play shortcuts, playlist selection advance, optional end auto-cue and bulk channel assignment.
- Floating interface editor opened from Settings, with live automatic saving, one user appearance and factory reset.
- Resizable panes and Manual/Newsroom table columns, with persistent widths.
- Larger Playing/Cued/Idle channel status badges with editable appearance.
- Manual rundown creation from Tria clip inventory.
- Clip cue, play, pause, eject, loop, channel assignment, and keyboard shortcuts.
- TSL tally listener with on-air warning support.
- Octopus MOS connection with lower/media and upper/rundown sockets.
- Newsroom mode with Octopus rundown discovery via `roReqAll`.
- Octopus MOS-object creation, update, device-aware deletion, Content Sync, and persistent request receipts.
- Automatic recovery of missing local MOS objects from fresh published rundowns, preserving their original IDs.
- Object-based Newsroom rows using the 2.x layout, transport-state badges, assigned-channel labels, loop preferences, and cue/play/assignment shortcuts.
- Live Octopus `roReplace` renumber updates without manually reloading the rundown.
- Controller-owned A-D assignments, loop preferences, and shortcuts for Manual playlists and individual MOS object uses.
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

Use **Refresh inventory** in Manual mode to request a complete list from the available provider and revalidate durations. The two Newsroom header refresh buttons are removed; automatic inventory and MOS rundown updates remain. Duration queries use AMP and are cached/deduplicated; openGear does not provide clip durations in the raw list. ID-change polling has been removed, and legacy inventory timing values are ignored.

## Workspace and channel display

Select **Manual** or **Newsroom** with the dropdown at the right end of the sidebar header. The top bar displays **Tria Controller** and connection/MOS/settings actions. The second bar aligns channel headings, list column headers and inventory/**Newsroom rundowns** above one continuous divider. Sidebar lists start directly below it. Selected rows retain their appearance when hovered.

Channels use plain A–D letters followed by larger **PLAYING**, **CUED** and **IDLE** badges. Playing is green, Cued yellow, and Idle follows the card background with a visible border. They display existing channel state; paused/stopped loaded clips use Cued. Disconnected channels show subdued last-known status with an explanatory tooltip. The connection circle and on-air letter warning remain separate. Badges have no transport action. Play has the active background while playing; Pause has it for a connected loaded clip that is cued/stopped. Idle/disconnected channels have neither highlight. The editor exposes Active transport BG, Playing TC BG and Playing TC color; playing TC colors apply to both TC and REM.

The factory appearance uses the operator's selected styling: 357 px Channels, 263 px sidebar, 35 px top/second bars and regular green TC/REM. Empty channels show **No clip** and **--:--:--:--**. Four equal channel rows always fit the available height. Spacing reduces first; unusually large styling scales down only when necessary to keep content and transport controls visible. The footer owns one continuous bottom-workspace divider, and both side sections have vertical separators in the second bar.

Drag the vertical pane boundaries or the handles between named table headers to resize. Arrow keys resize a focused handle by 5 px, or 20 px with Shift. A boundary changes its two neighboring widths while the trailing edge stays fixed. Widths save automatically; Manual and Newsroom preferences are independent. All columns fit inside the list pane, including after sidebar resizing; there is no horizontal scrollbar. Pane boundaries reserve at least 458 px for the list. Full-name hover text remains available for truncated entries.

The app starts in **Newsroom**. Until selection, the list shows **Select a rundown** across its full width; loading and selected-empty rundowns have separate messages.

Each channel's rail shows live position using its confirmed loaded clip's cached duration and the existing TC display. With supported OGP positioning available, drag to preview a target TC, then release to stop and seek. Escape cancels. Keyboard arrows/Home/End preview a target; Enter commits. The submitted target stays visible until its confirmed stopped-position snapshot arrives; older feedback cannot expose the pre-seek thumb position. A seek never resumes playback. Each channel also has Rewind to Start, which seeks to frame zero and leaves the clip stopped/cued. Unknown duration, unconfirmed clip, pending loop operation or unavailable OGP positioning leaves the rail read-only. Existing on-air warnings remain visible and do not block an intentional seek.

Keep **Tria Explorer Chain** off on channels that must seek independently. Its native chain can duplicate OGP position changes across linked channels. This is separate from the controller's session-only Gang Play button; the app does not automatically change the server's Chain setting. See the [four-channel hardware check](docs/operator-workflow.md#four-channel-hardware-check--2026-12-07).

The bottom-right chain button enables **Gang** for that channel, session-only. A channel Play click or channel Play shortcut dispatches Play to the already-loaded, ready members of its group, reporting skipped/unready channels. Playlist Play remains independent and advances selection to the following displayed row after an accepted Play command. See [Operator workflow and positioning](docs/operator-workflow.md) for auto-cue, the Auto hold column, playing-row colors, CH auto-assignment, native positioning requirements and validation status.

## Loop state and operator feedback

Manual playlist rows display their saved loop preference while idle for the next cue. A cued/playing clip displays its channel's actual repeat state. The channel button and active inline buttons send AMP Loop On/Off; an idle row only saves its preference, never changing a different clip on its assigned channel. Inline icons, menu actions and keyboard shortcuts share this behavior.

OpenGear channel feedback takes precedence over AMP status. Explorer changes update channel and active-row displays, without overwriting saved row preferences. Tooltips identify Off, Loop, Loop To, Ping-Pong, Ping-Pong To or unknown state and its source. Player-panel loop buttons show a pending outline while commands await confirmation. Inline loop buttons report pending state through their tooltip and accessibility attributes, without a yellow border. An ACK alone is not success. Confirmation times out after two seconds. Cue-time preferences are applied after the matching loaded ID and Busy clearance, using the latest choice; obsolete work is cancelled on another cue/eject/disconnection and unconfirmed loads expire after five seconds.

Real inventory additions/removals appear in the status line. Bulk changes show counts and affected paths in a tooltip. Initial/folder loads show the inventory count; identical scans and duration updates stay quiet. Renames remain removal/addition because the raw list provides no stable clip identifier. Active warning/error messages take precedence.

Footer indicators are ordered **OpenGear, MOS, AMP, TSL**. Settings uses the same compact indicators for its four MOS endpoints. The main-window MOS control manages the connection; the duplicate settings control has been removed. Checkboxes occupy individual rows, and shortcut bindings use 120 px input-first rows.

Inline loop indicators hold their last settled state while a command is pending, then update once feedback has stayed unchanged for 600 ms. This suppresses transient cue/feedback flicker in Manual and Newsroom rows. Inline icons remain visually steady during cue confirmation; focusing controls leaves no selection ring. Idle preferences and player-panel feedback remain immediate; clicks and shortcuts always use the latest actual feedback. Changing a row's clip or channel cancels its old display timer.

## Logging

Existing daily JSON-line files remain in the application's `userData/logs` directory; open them from Settings. Application, AMP (including openGear), and MOS each have independent Off/Normal/Debug controls that take effect immediately. Existing profiles inherit their previous level until changed.

- **Off:** omit that domain's records.
- **Normal:** keep lifecycle events and warnings. openGear entries contain timestamp, severity, domain and event name, such as `opengear.connected`, `opengear.inventory.received`, `opengear.fallback.started` and `opengear.recovered`.
- **Debug:** include raw traffic for the selected protocol. AMP/openGear includes binary frames encoded as base64 and decoded JSON; MOS includes complete XML. Ignored openGear transport/timecode messages remain raw Debug traffic only.

Writes are buffered, ordered and asynchronous; shutdown flushes pending records. Logging does not publish UI updates. [Architecture and validation](Documents/releases/2.1.0.md) describes cache, IPC and rendering behavior.

## Development

Open **Settings → Interface → Show Editor** to adjust the real workspace live.
The [interface editor documentation](docs/ui-style-editor.md) describes automatic
persistence, factory reset, global/individual separators and channel status controls.
The editor starts hidden, and X hides it without reverting changes. No developer
configuration flag is used. Style/layout preferences stay separate from playback/MOS
settings. Each Logging level selector now shows Off, Normal and Debug in one row.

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

## MOS objects and Newsroom

Version 4.1.0 selectively adapts the **3.1.0** MOS-object workflow to the cleaned **4.0.0 / 2.1.3** foundation on branch **version-4.0.0**. The AMP transport, OGP inventory/fallback, LoopController, incremental rendering, Manual playlists, tally and on-air protection retain the 2.1.3 architecture. The 3.1.0 branch remains preserved as a reference.

Create a VIDEO object on the configured Octopus device using the exact Tria clip ID as its Name. The controller assigns an immutable object ID, rejects duplicate names, and publishes readiness only from a complete current inventory with a positive actual duration. Planned Octopus duration does not make missing media ready. The catalog is populated by Octopus creation requests or recovered published-rundown references; Tria inventory is not automatically published as Media objects.

From 4.5.5, receiving a fresh rundown or accepted story update automatically adds any missing local object with its original `objID` and MOS clip name (`objSlug`, or Octopus's `itemSlug` when absent). Existing records are retained. A lost catalog no longer requires recreating published objects in Octopus: reconnect and republish/reload the relevant rundowns. Recovery starts NOTREADY and validates media normally. Unused Media objects absent from received rundowns cannot be recovered this way, so continue backing up the complete profile. No automatic cleanup, REST credentials or API license is required. See [recovery details](docs/mos-object-message-flow.md#recovery-from-published-rundowns).

Newsroom shows matching MOS object items from the selected rundown using the 2.x columns: Item, Story, Clip name, Loop, Cue/Play and Ch. Cue/Play shows the current CUED/PLAYING badge (blank while idle); Ch shows only the assigned channel or `-`. Cue/play and A-D assignment remain available through the existing shortcuts; repeating the assigned channel shortcut clears it. Every object use has independent state keyed by rundown, story, item and object IDs. Incoming Octopus assignments, custom columns and story titles cannot choose a clip or route it. A Manual cue releases MOS ownership even when it loads the same clip. The UI displays one selected rundown. Player state and item ownership are committed before MOS feedback is published, so immediate status callbacks cannot replace a first CUE with READY or revert PLAY to CUE.

Retired column-based state stays archived and is never converted to object assignments. Existing 3.x catalogs and real per-item preferences are reused, preserving immutable IDs, Manual playlists, DEV settings and runtime files. Use device-aware Media **Delete** so a later Content Sync cannot restore an object deleted only in Octopus. Octopus currently acknowledges an empty item channel without clearing its displayed label; local clearing still works.

The MOS Disconnect toggle and confirmed normal close first send ITEM-level **NOT READY** for this device's uses across all active cached rundowns, plus `mosObj` updates with **objAir=NOTREADY** for every non-deleted catalog object. This clears both the transport label and Octopus's separate object READY badge. Durations, IDs, assignments and playlists are preserved; availability changes advance the persisted object revision. A temporary **Updating Octopus Objects before MOS disconnect. Please wait** notice (or **before shutdown** on close) remains until the final updates finish, with one shared two-second acknowledgement deadline for both MOS ports. MOS Disconnect leaves AMP/OGP playback and tally running. Reconnect republishes the catalog and restores READY only from complete, current inventory with a positive duration. Cue/play do not change object media readiness. Delivery is best effort if a port is unavailable or acknowledgements time out; a crash or forced termination cannot guarantee these final updates.

See [MOS message flow and architecture](docs/mos-object-message-flow.md), [Octopus configuration](docs/octopus-configuration.md), and the historical [4.0.0 cleanup baseline](docs/newsroom-baseline.md).

## UI design references

The [4.2.0 implementation plan](docs/ui-4.2.0-implementation-plan.md),
[requirements](docs/ui-4.2.0-requirements.md) and
[selected design values](docs/ui-4.2.0-design-values.json) record the implemented
original layout and read-only progress display. The current interactive positioning behavior is documented in [Operator workflow](docs/operator-workflow.md).

## Changelog

### 4.5.5 — 2026-12-07

- Recover missing local MOS objects from fresh full rundowns and accepted selected/background story and element updates, retaining original IDs. Repeat intake is idempotent; normal new-object creation is unchanged.
- Persist recovery seeds before readiness/status callbacks, then validate availability and actual duration through the existing inventory path. Keep existing records, deletion tombstones/retained delete receipts and objects outside published rundowns; skip conflicting or incomplete references and report storage failures for retry.
- Preserve the current UI, saved styling, DEV settings, playlists and per-item preferences. No Media-list API dependency or automatic garbage collection. Objects not referenced by received rundowns still require a backup or later incoming reference.
- Validation: 102 focused catalog, recovery, rundown/parser, storage and first-CUE/PLAY controller tests, including the preserved runtime XML parser; typecheck and scoped lint/format checks. Staged package verification preserves 4.5.4 UI assets and runtime libraries byte-for-byte. Isolated packaged persistence/restart checks use no production transport commands.

### 4.5.4 — 2026-12-07

- Fixed read-only seeking for clips with odd native lengths. The reported channel C clip has 2065 native units and an AMP duration of 1032 display frames; the adapter now recognizes whole-frame rounding at two native units per display frame instead of requiring a perfect division.
- Accepts only exact one-unit/display-frame lengths or exact floor/ceiling rounding at two units/frame. Larger mismatches and invalid/unknown lengths remain unavailable. The AMP whole-frame range is unchanged; converted targets must also stay inside the native range, including after length updates during a seek.
- Preserved the 4.5.3 IPC confirmation fix, UI styles, transport sequencing, loop preferences and saved state.
- Pre-install validation: 68 focused OGP capability/transaction and IPC/reply checks, TypeScript, scoped lint/format, replay of the captured native C descriptor and unpacked-package verification. No full regression cycle or live transport commands in those checks.
- Follow-up hardware acceptance: four different clips cued on A-D through the installed app; 14 independent slider seeks, including seeking from playback on every channel, confirmed in 6-94 ms from the first stop write. Other channels retained their positions, and no slider snap-back or display-confirmation timeout was observed. Native Tria Explorer Chain was enabled on C/D; disabling those two native flags resolved their linked movement. This was a server configuration correction; runtime version remains 4.5.4. All four clips were left stopped at the beginning with repeat settings preserved. See [acceptance details](docs/operator-workflow.md#four-channel-hardware-check--2026-12-07).

### 4.5.3 — 2026-12-07

- Fixed seek confirmation delivery: the shared IPC wrapper now returns the typed seek result through the real preload bridge. Previously it discarded that result, causing a renderer exception and a 2.5-second slider display timeout after an already-confirmed seek.
- Missing/malformed replies now release the local target immediately with an operator notification. Wrong clip/channel/target replies are rejected; promise errors are handled. Successful seeks still hand off to the matching confirmed snapshot without thumb jumps.
- Retained OGP stop-and-position verification, transport commands, timebases, styling and saved state. No protocol switch or fire-and-forget transport was introduced.
- Validation: 48 focused IPC/reply/OGP/player checks, TypeScript, scoped lint/format, the real Electron IPC wrapper plus preload/renderer path, and unpacked-package verification. The isolated renderer became available 14.5–15.3 ms after simulated hardware confirmation on A–D, without watchdog fallback; this is UI handoff timing, not a live seek benchmark. No full regression cycle or production transport test.

### 4.5.2 — 2026-12-07

- Captured the current effective appearance and both mode grids as factory defaults, including 357 px Channels and a 263 px sidebar. Factory reset restores the captured widths; existing saved overrides remain usable.
- Fixed B–D seeking by resolving Tria's shared STRUCT_ARRAY writability metadata while retaining each channel's clip, length and explicit overrides. Added independent A–D transaction coverage.
- Kept submitted slider targets visible through confirmation and snapshot handoff, with cancellation/failure recovery and a normal arrow cursor. Seek IPC now returns a typed outcome and confirmed snapshot revision.
- Added channel-specific Rewind to Start (stop/cue, no Gang propagation), active Play/Pause backgrounds and persistent editor controls for active transport and playing TC/REM colors.
- Validation: 120 focused OGP/controller/operator/preference/player/layout tests, type checking, scoped lint/format, isolated real-renderer interactions and staged unpacked-package checks. Both modes fit four channels and seven columns at 1920×1080 and 1120×720. Read-only native Tria inspection confirmed A–D writable metadata; no new live transport test or full regression cycle. The previously documented nonzero-source-TC fixture limitation remains.

### 4.5.1 — 2026-12-05

- Kept playing-item color stable on hover in both modes. Other unselected rows brighten their own background instead of changing hue; selected rows and warning priorities remain intact. Removed focus selection rings from buttons, dropdowns and text inputs while retaining functional focus and operational pending/warning indications.
- Renamed the column to **Auto off**, matched its off/on button background, border and size to Loop, and made only the enabled square red. Added configurable **O** (`KeyO`) for toggling Auto off on the selected Manual/Newsroom item, preserving existing shortcut assignments.
- Added **Start from selected line** to CH auto-assignment. Rows above the selection stay unchanged; filtering/protections still consume no assignment slots. Missing or changed selections reject the batch rather than falling back to the top.
- Fixed the non-draggable slider after loading another clip: invalidate old clip-bound positioning metadata, request a fresh coherent OGP channel-table descriptor, and publish capability changes. Refreshes are coalesced on clip change, with no new periodic polling. Unknown metadata remains read-only; stop/position commands and their confirmation behavior are unchanged.
- Validation: 110 focused assignment, shortcut, object UI, controller and OGP checks, TypeScript, scoped lint/format, production/unpacked verification and isolated real-renderer checks of hover colors, focus, Loop/Auto off parity, shortcut toggling, selection-scoped assignment, slider re-enable/drag and contained seven-column/four-channel layouts. Read-only Tria probes verified the native descriptor response shape. No live transport commands or full regression cycle were used for this patch.

### 4.5.0 — 2026-12-05

- Defaulted startup to Newsroom and fixed full-width unselected/loading/empty rundown messages. Preserved the approved layout, adding the requested Auto column, CH assignment gear and per-channel Gang controls within fitted columns/four visible channels.
- Added release-to-seek OGP stop/position transactions, clip/timebase validation, fresh feedback confirmation, cancellation and error reporting. Dragging only previews locally; seeking leaves the clip stopped/cued and preserves loop preference and MOS ownership. Unsupported positioning remains read-only.
- Added channel-only Gang Play and F1–F4 channel Play shortcuts, accepted playlist Play selection advance, Operator end auto-cue/delay and playing-row color preferences. Auto-cue requires an explicitly owned play session, confirmed end/repeat-off feedback and a ready same-channel target; intervention/list changes cancel it. The green Auto stop button holds after that source item.
- Added validated current-list round-robin assignment with channel pool, fill-empty option, independent cued/playing protections and literal name exclusion. Unprotected active reassignments release the row association without stopping/ejecting hardware. Preserved profile, playlists, MOS preferences and saved styling.
- Validation: 152 focused tests, TypeScript, scoped lint/format, production build and isolated real-renderer checks. Renderer checks cover three viewports/both modes, seven-column containment, four-channel fit, startup/empty states, slider release/Escape, Gang, channel shortcuts, modal isolation and Operator save. No full regression cycle. In the separately authorized channel A window, live OGP beginning/middle/last-frame and seek-from-Playing checks passed on the operator-designated clip, retaining repeat-off and leaving it cued at the beginning. The live test exposed and fixed the required indexed-array confirmation read. All 13 transport writes targeted A; B–D received none. The operator confirmed all available clips are zero-based. Nonzero-source-TC material remains untested; this release is validated against the current zero-based library.

### 4.4.1 — 2026-12-04

- Fixed eject-state flicker: a sticky AMP cue-complete flag no longer changes an empty channel from Idle to Cued. Loaded-clip play/pause feedback and cue/loop sequencing remain intact.
- Constrained table resizing to neighboring column pairs, locked the trailing edge, and fitted saved widths to the current pane. Sidebar resizing preserves the list's minimum width; horizontal scrolling is removed.
- Fitted all four channels to equal-height rows. Spacing adapts first, with content scaling only when required by dense styles or smaller windows; transport controls remain visible.
- Added second-bar vertical separators at both side sections, using the existing separator style controls.
- Validation: 81 focused controller/loop, preference, layout, player and shortcut tests, scoped lint/format, production build and unpacked-package checks. Offline rendering used the operator's saved appearance at 1920×1080, 1920×1049, 1366×900 and 1120×720; tested drag/keyboard limits, sidebar boundaries and enlarged editor settings. No full suite or production playback test.

### 4.4.0 — 2026-12-04

- Promoted the operator's saved appearance to factory defaults. Added Settings → Interface → Show Editor, close control, automatic persistence and permanent factory reset. Removed developer-mode gating; existing style files migrate with an original-file backup.
- Added larger read-only Playing/Cued/Idle badges after channel letters, with a Channel status indicator editor section. Disconnected states are marked last known; channel transport and MOS behavior are unchanged.
- Added persistent pane and table-column resizing, independent Manual/Newsroom widths, keyboard handles and aligned horizontal scrolling. Added global separator thickness/color controls with individual overrides.
- Moved mode selection to the sidebar header, removed both Newsroom refresh buttons, renamed Newsroom rundowns and the visible app title, removed sidebar top padding, stabilized selected-row hover, unified the footer divider and fixed horizontal Logging selectors.
- Validation: 38 focused preference/migration, layout, player, shortcut and incremental-update tests; scoped lint/format, production build and offline Electron rendering at three sizes in both modes. The renderer checked live editor changes/reset/persistence, status transitions, resize gestures/keyboard, header alignment, hover, footer and Logging. Unpacked packaging is verified separately. No full suite or production playback test.

### 4.3.0 — 2026-12-04

- Added a draggable, collapsible developer style editor for the real UI, gated by a startup-only `developer-tools.json` flag; operator Settings has no developer toggle.
- Added live full-workspace color, dimension, spacing and font-weight controls, including regular TC/REM weight. Release defaults and operational warning/state colors are preserved.
- Saved validated overrides in a separate local file with ordered atomic writes, normal-close flushing, error/retry feedback and reset to release defaults. Saved styling stays active when the editor is hidden.
- Isolated editor keyboard input from playback shortcuts. AMP/OGP/MOS, assignments and the read-only rail retain their existing behavior; interactive seeking remains deferred.
- Validation: 35 focused style/persistence and affected renderer/shortcut tests, TypeScript, scoped lint/format, production build and unpacked-package verification. Isolated Electron rendering checked all 75 controls present, live edits, save failure/retry, dragging, collapse/expand, keyboard isolation, persistence with the flag off and reset. The default workspace passed both modes at three window sizes. No production playback or full regression cycle.

### 4.2.0 — 2026-12-04

- Implemented the selected main-window layout: mode dropdown and Newsroom Tria refresh in the Channels header, one continuous second-bar divider, aligned semantic list headers, compact 320 px channels and 208 px sidebar. Removed the top-bar toggle and middle Newsroom lineup-name/refresh strip.
- Applied the chosen channel colors, plain regular-weight letters, visible empty clip/timecode fields, inline green regular-weight TC/REM, smaller transport controls and read-only position rails. Short windows scroll channels; full names remain available on hover. Existing diagnostics, short/offline/on-air warnings, assignments and loop feedback remain.
- Added confirmed exact-ID cached duration as runtime-only player metadata. Position follows existing TC smoothing without new polling, transport commands, seek IPC or persisted state. Unknown/unconfirmed/disconnected positions stay unavailable.
- Validation: 113 focused UI, progress, controller, snapshot, loop, on-air, shortcut and MOS-object tests; type/lint/format checks, production compilation and unpacked-package verification. An isolated production-renderer harness passed Manual/Newsroom at 1920×1080, 1366×900 and 1120×720, header alignment, live/pause/loop/disconnect/eject position, mode/input shortcut isolation, Manual removal/reordering and channel-D scroll access, with no network requests. No full regression cycle or live hardware playback was run.

### 4.1.4 — 2026-11-30

- Made the MOS Disconnect toggle send final ITEM NOT READY updates before closing its sockets, with an automatic operator notice and the same two-second acknowledgement deadline used on normal close. Duplicate requests share one operation; reconnect is blocked until it finishes. AMP/OGP playback and tally continue.
- Added `mosObj objAir=NOTREADY` on intentional disconnect and normal close for all non-deleted catalog objects, including objects outside active rundowns, so Octopus's object READY badge agrees with device availability. Preserve IDs, durations and preferences; persist availability revisions and suppress late READY publications.
- Reconnect resets the disconnect guard, revalidates readiness from complete current inventory and republishes the catalog. Incomplete inventory cannot restore a saved READY flag. Pending deletion tombstones remain durable and replay on reconnect.
- Validation: 55 focused MOS-service/controller, inventory-readiness, queue, IPC and notice tests; changed-file lint/format checks, production compilation and unpacked-package verification. No full regression suite or live playback test was run. Normal operating screens are unchanged.

### 4.1.3 — 2026-11-30

- Added an automatic shutdown notice after confirming Exit: **Updating Octopus Objects before shutdown. Please wait**. It remains visible while final MOS statuses and logs finish, then closes automatically without another operator action.
- Kept the normal operating UI, CUE/READY fix and bounded ITEM NOT READY delivery from 4.1.2 unchanged.
- Validation: five focused notice lifecycle and controller shutdown tests, an isolated Electron notice preview, changed-file lint/format checks, production compilation and unpacked package verification. All five operating-screen files remain byte-for-byte unchanged. No full regression suite or live playback test was run.

### 4.1.2 — 2026-11-30

- Fixed the first-cue CUE/READY reversal by updating the player, item and channel owner before publishing MOS status. Applied the same ordering to PLAY and previous-owner STOP/readiness feedback during channel handoffs.
- Added ITEM-level NOT READY on confirmed normal close for this device's object uses across active rundowns, with a two-second acknowledgement deadline, stale-status queue cleanup and protection against late playback feedback. Catalog media readiness and channel labels are preserved.
- Kept the 4.1.1 UI, AMP transport, cue/loop confirmation and MOS wire format unchanged.
- Documented Octopus's ITEM/not-ready-rundown acceptance requirements and the Content transport field, `Statuses (obj.statusIds)`.
- Validation: 48 focused MOS-controller, MOS-service, loop and shutdown tests, including real synchronous callbacks, first/repeat cue, play, channel handoffs, rejected loads, device/rundown scoping, final-status acknowledgements, timeout, disconnect and repeated close; changed-file lint/format checks, production compilation and unpacked package verification. No full regression suite or live playback test was run.

### 4.1.1 — 2026-11-30

- Restored the 2.1.3 Newsroom presentation: six columns, original widths and colours, inventory refresh, current-state Cue/Play badge and single assigned-channel label. Removed Ready/MOS columns and inline cue/play/A-D action buttons.
- Kept MOS-object identity, playback logic, loop controls and keyboard commands unchanged. The reported missing Octopus transport-state feedback remains for the next MOS investigation.
- Validation: focused Newsroom rendering and keyboard tests, changed-file lint/format checks and production compilation. No full regression suite or live transport test was run.

### 4.1.0 — 2026-11-30

- Ported 3.1.0 MOS-object create/update/delete, duplicate rejection, ACK retries, durable receipts/tombstones, restart recovery and catalog-only Content Sync into the 4.x baseline.
- Added configured-device object intake, partial story-edit merging, independent per-use assignments/loop/playback ownership and ITEM-only status feedback across active rundowns.
- Restored object-based Newsroom controls through the existing LoopController and keyed incremental updates. Kept custom-column routing, title fallbacks and column writeback retired.
- Guarded readiness against incomplete/stale inventory and empty AMP fallback after a populated OGP baseline; positive actual duration is required. Added independent Application/AMP/MOS logging controls without changing buffered writes.
- Reuse actual 3.x object state without migrating archived column assignments. No automatic Tria Media publication, proxies or thumbnails.
- Validation: 189 offline tests, type checking, lint, formatting, rendered Manual/Newsroom loop checks and Windows x64 unpacked packaging. Live DEV metadata create, duplicate rejection, immutable-ID update and device-aware delete passed; the temporary object was removed and existing objects were unchanged. Tria playback was not exercised.
- Known Octopus limitation: empty `itemChannel` is acknowledged but may retain the previous channel label in Octopus.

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
