# 4.2.0 implementation plan

Planning checkpoint: 2026-12-04. This document proposes implementation; work has
not started. The current application remains 4.1.4. Only AMP Controller is in
scope, in the isolated `version-4.0.0` checkout. Preserve the main 3.1.0 checkout,
Media Taxi and unrelated work.

## Recommended slider scope

Deliver the agreed UI and a **live, read-only clip-position display** in 4.2.0.
Defer click/drag seeking to a separate transport-feature plan, proposed as 4.3.0.
The rail moves with existing playback feedback; pointer/keyboard interaction
sends no transport command. Live progress is a recommended extension to the
original appearance-only requirement, not previously approved implementation.

The app already receives loaded clip identity, transport state, current TC and
remaining TC, caches confirmed durations by exact command ID, and interpolates
displayed TC locally. It has no dedicated seek command, confirmation lifecycle
or seek IPC endpoint. A working display is therefore much smaller in scope than
new transport control.

Seeking requires frame/timebase encoding, Busy/position confirmation, playing
versus cued behavior, stale-request cancellation, loop interaction and on-air
enforcement. [Ross's AMP setup guide](https://help.rossvideo.com/tria/Tasks/Setup/Server/RS422-AMP.html)
documents configurable frame/field TC reporting; a new write operation must be
validated on the installed Tria. ACK alone is insufficient to confirm position.
[RossTalk GOTO](https://help.rossvideo.com/carbonite-device/Topics/Protocol/RossTalk/TRIA/RT-TRIA-Comm.html)
is a different protocol; do not add another transport connection to bypass the
missing AMP path. Consult the supplied AMP specification for a later seek plan.
No hardware probe is authorized by this planning request.

## 1. Apply the latest design baseline

Use [the requirements](ui-4.2.0-requirements.md) and
[the selected values](ui-4.2.0-design-values.json). Latest full-window choices
supersede the earlier single-channel defaults:

| Area                      | Baseline                                                                        |
| ------------------------- | ------------------------------------------------------------------------------- |
| Channels / source sidebar | 320 / 208 px desktop widths                                                     |
| Channel frame             | #131816 idle/cued, #26332e playing; 10 px padding, 16 px section gap            |
| Dividers                  | #191A24; 2 px pane divider                                                      |
| Channel header            | 24 px; plain 20 px letter, weight 400; existing connection circle               |
| Clip name                 | 16 px, #eeeeee; No clip when empty                                              |
| TC / REM                  | Inline labels; 15 px values, weight 400, #4BB83F; 11 px labels                  |
| TC field                  | #1a1a1a at 25% opacity, 4 px radius, 8/5 px horizontal/vertical padding         |
| Position rail             | 4 px rail, 13 px thumb, 25 px block; aligned with outer TC/REM edges            |
| Transport buttons         | 33 × 26 px, 4 px gap; retained colors and 4 px radius                           |
| Top / shared bar          | 38 / 36 px; thin top-bar separator, one shared-bar bottom border                |
| Playlist                  | 42 px rows; #1D1D25 separators, #1d3a37 selected fill, #008E63 selected outline |

The 224 px channel height is a preferred size. At shorter supported heights,
allow channel content to scroll rather than clipping controls; keep the shared
header outside that scroll area. Preserve the desktop minimum of 1120 × 720.
The conversation preview's mobile stacking is not a production-window requirement.
Sample channel B/Playing/Connected, demo clips and static thumb position are not
runtime defaults. Do not ship preview styling controls or fabricated sample state.

## 2. Restructure the bars and workspace

Primary files: `src/renderer/App.tsx`, `styles.css` and the list/sidebar components.
Keep any shared header logic in a small presentation component.

1. Use shell rows for app bar, common header, flexible content and footer instead
   of hard-coded viewport-height subtraction.
2. Retain app name and existing connection/MOS/settings actions in the top bar.
   Remove its Manual/Newsroom toggle and add the thin bottom separator.
3. Align Channels, active list headers and Inventory/MOS rundowns in one second
   row whose parent owns the continuous bottom border.
4. Put a compact Manual/Newsroom dropdown in the Channels section, as confirmed
   by the operator. Reuse existing `appMode` and mode-specific shortcuts; retain
   startup behavior and avoid a new persistence setting.
5. Remove the middle Newsroom lineup-name/Tria-refresh strip. Preserve its Tria
   refresh action as a compact icon beside the Channels dropdown. Keep the right
   sidebar's Octopus refresh and existing Manual inventory controls.
6. Share each mode's column geometry between headers and rows. Preserve accessible
   header associations, row selection, Manual drag/drop and removal, scrolling,
   auto-scroll and empty/loading states. Avoid duplicate header rows or separate
   panel borders masquerading as the shared line.
7. Style the existing footer while retaining real errors, connection indicators,
   cached-inventory/offline-rundown warnings and version information.

## 3. Implement the channel presentation

Primary files: `PlayerPanel.tsx`, `styles.css` and a focused position-display
component.

- Show the plain channel letter with equal top/left padding; remove the letter
  box, green stripe and Vtr1–Vtr4 text. Preserve the connection dot, tally/on-air
  state and existing protection. Adapt on-air styling to the plain letter.
- Always show clip name/No clip and TC/REM. Empty or invalid TC uses --:--:--:--.
  Keep labels and values on one line, with the chosen lighter background.
- Use the selected shared values for A–D; keep long names truncated with full
  accessible/hover text. Place the rail below the combined TC/REM width.
- Preserve actual Play/Pause/Loop/Eject handlers and icons, pending loop feedback
  and shortcuts. The mockup's substitute upload glyph is not an Eject-icon change.
- Keep current single-state Cue/Play and single assigned-channel labels in lists;
  do not restore Ready/MOS columns or inline cue/play/A–D button groups.

## 4. Add read-only progress

1. Add a pure calculation from valid elapsed TC, confirmed loaded duration and
   configured display frame rate. Clamp elapsed/duration to 0–100%. Unknown,
   malformed or zero-duration data produces an unavailable rail.
2. Project optional runtime-only `PlayerState.clipDuration` from the existing
   duration cache, matched to the exact confirmed loaded command ID. Do not query
   AMP again, guess from clip names/planned MOS durations or persist this field.
   No loaded clip means no projected duration.
3. Use the same smoothed time sample as TC/REM, without a second animation timer.
   Keep authoritative device feedback as the anchor and preserve existing TC
   conventions; this UI release does not alter AMP frame/field decoding.
4. Hold position while cued/paused; advance while playing; follow device loop
   wraps. Reset on clip change/eject and stop advancing on disconnection. Never
   reuse a different clip's duration or invent a percentage when data is unknown.
5. Render the rail/handle with read-only progress semantics and a channel-specific
   accessible label. Clicking, dragging and keyboard input cannot cue/seek/play.
6. Preserve incremental snapshots: a duration update affects player metadata;
   animation does not rebuild playlists or MOS catalogs.

Expected supporting edits: `src/shared/types.ts`, snapshot projection in
`appController.ts`, the existing time-display hook and a small progress helper.
No AMP write command, seek IPC/preload API or MOS publication-rule change belongs
in this scope.

## 5. Focused checks

- Render both modes at 1920 × 1080, 1366 × 900 and 1120 × 720. Inspect aligned
  headers, one continuous separator, readable channels, scrolling and empty,
  cued, playing, disconnected and on-air appearances.
- Verify mode changes send no transport commands; a focused dropdown/input must
  not trigger cue/play shortcuts. Retain relevant Newsroom UI/shortcut, Manual
  list interaction, on-air guard and loop-pending tests.
- Test progress at start/mid/end, clamping, 25/50 fps arithmetic, malformed/unknown
  and one-frame durations, pause, loop feedback, exact-ID matching, replacement,
  eject and disconnect. Assert zero transport IPC from rail input.
- Check snapshot sharing for optional player duration; unrelated rows remain
  shared. Preserve the 4.1.4 CUE/READY fix and item/object NOTREADY disconnect/
  close behavior without modifying their protocol paths.
- Run relevant tests, type/lint/format checks and production compilation. Inspect
  the renderer with an isolated profile and mocked hardware. No unrelated full
  regression cycle or production playback is needed to validate this UI change.

## 6. Release when implementation is requested

- Bump authoritative package/lock metadata to 4.2.0. Update README and its dated
  inline changelog, requirements and affected operator/development docs.
- Build and verify the complete unpacked package and runtime dependencies in
  staging. Back up the profile and preserve settings, playlists, MOS catalog,
  per-item assignments and runtime state.
- Replace `release/win-unpacked/` after checks pass and the app is safely closed;
  retain only the current runnable build.
- Commit and normally push the scoped version change, verify the remote commit,
  and report the executable and commit. Preserve the 3.1.0 reference and Media Taxi.

## Next plan: interactive seeking

Validate a documented AMP operation on the installed Tria in a separately
authorized test window using a disposable clip and non-production output. Decide
whether initial support is limited to cued/paused clips; never silently resume
playback after seeking.

Require one command on committed release rather than continuous commands during
dragging, exact loaded-clip/generation checks, frame/bounds validation, main-process
on-air enforcement, Busy/position confirmation, timeout/NAK handling and cancellation
on cue/eject/disconnect. Verify loop state, local ownership and Octopus transport
feedback stay consistent. An unverified seek command is not a late addition to 4.2.0.
