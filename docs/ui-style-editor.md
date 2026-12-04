# Developer style editor

The floating editor introduced in 4.3.0 changes the real application UI immediately.
It is a local developer tool, hidden by default. It has no entry in operator Settings.

## Enable it

Create or edit `%APPDATA%\amp-controller-mos\developer-tools.json`:

```json
{
  "devmode": true
}
```

Restart AMP Controller. Only the literal JSON boolean `true` enables the editor;
a missing file, invalid JSON, `false`, or the string `"true"` leaves it hidden.
The flag is read at startup, including in the unpacked executable. Development
launches with `TRIA_DEV_USER_DATA` use that isolated profile directory instead.

Drag the editor by its heading. Collapse/expand it with the heading button. The
panel floats over the workspace, stays within the window and has its own scroll
area. Expand a group to adjust colors, sizes, weights, spacing or dimensions.
Color controls support a picker and six-digit hex input. TC/REM value weight
includes regular 400. Timecode text still scales down to fit its available space.

The controls cover layout, top bar, the continuous second bar, channel frames and
headings, clip names, TC/REM, position rails, transport buttons, Manual/Newsroom
rows, sidebar and footer. Connection, on-air, short-clip, offline and transport
state colors retain their diagnostic meaning. No control changes clip selection,
assignments, protocol settings, playback, or the actual position shown by a rail.

## Persistence

Changes apply live and save automatically to the separate profile file
`ui-style-overrides.json`. The footer shows Saving, Saved locally, or a save error;
use **Save again** after resolving an error. The main process serializes/coalesces
writes, replaces the file atomically and flushes pending writes during normal close.
Unexpected process termination can lose an edit that has not yet been saved.

Saved styles remain active across launches **even when `devmode` is false**. That
flag hides only the editor. To return to the release appearance, enable the editor
and click **Reset release defaults**; the empty override set is saved automatically.
No playlists, DEV/MOS settings, catalog objects, cached rundowns or runtime files
are migrated or cleared. The local developer/style files are not committed.

The persisted format is:

```json
{
  "schemaVersion": 1,
  "values": {
    "time-weight": 500,
    "channel-background": "#131b18"
  }
}
```

Only the keys, bounds and types in `src/shared/uiStyles.ts` are accepted. Unknown
keys, out-of-range values, arbitrary CSS, invalid colors and non-finite numbers
are ignored. Invalid or unsupported style files fall back to release defaults
without being rewritten at startup; load errors appear when the editor is enabled.
Editing IPC is rejected by the main process when developer mode is disabled.

## Implementation and validation

`DeveloperStyles` owns only these two local files. Dedicated IPC and preload
methods carry validated style preferences separately from application snapshots.
`useDeveloperStyles` updates allowlisted CSS variables on the app shell; the editor
uses an independent palette so app styling cannot make its controls unreadable.
Edits never pass through AMP, OGP, MOS or playlist storage. Keyboard events inside
the editor stop before the Manual/Newsroom playback shortcuts.

Focused checks cover validation, the developer gate, restart persistence with the
flag off, reset, ordered writes, shutdown flush, corrupt files and save retry.
An isolated Electron renderer harness checks live changes, floating/collapse
behavior, keyboard isolation, both workspace modes and default layout without
production connections. Interactive seeking remains deferred.
