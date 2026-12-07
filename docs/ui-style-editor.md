# Interface editor and layout

In 4.4.0, open **Settings → Interface → Show Editor**. The editor floats over the
real workspace. Opening it closes Settings without saving unrelated settings
drafts. Drag its heading, collapse/expand it, or use X to hide it. Each launch
starts with the editor hidden. Appearance changes remain active when it closes.
There is no developer-mode flag and no manual Save button.

## Factory and user appearance

The factory appearance captures the operator's effective styles and both mode grids on
2026-12-07 for 4.5.2. It includes 357 px Channels, a 263 px sidebar, 35 px bars,
27 px status badges and the chosen TC/list/button palette. The effective catalog in
`src/shared/uiStyles.ts` drives CSS variables. `src/shared/uiFactoryValues.ts` records
the captured styles and independent Manual/Newsroom grid preferences. Saved widths
still fit to the available pane rather than fixing the window to one resolution.

The editor applies changes live and saves automatically. The status line reports
Saving, Saved locally or an error; Retry appears only after a failure.
**Restore factory defaults** immediately applies and saves the factory appearance,
restores the captured factory grids and leaves the editor open. There is one
saved user appearance per operating-system profile, without named presets.

The separate profile file is `%APPDATA%\amp-controller-mos\ui-style-overrides.json`.
Development launches using `TRIA_DEV_USER_DATA` use that isolated profile instead.
The format is schemaVersion 2 with `values` and `columnWidths` (independent `manual`
and `newsroom` maps). Only known keys and valid bounded values are accepted. The
main process coalesces/serializes writes, replaces the file atomically, and flushes
pending changes on normal close. An edit not yet saved can be lost on forced exit.
Invalid/unsupported files are reported and left intact at startup.

A valid 4.3.0 file is archived as `ui-style-overrides.json.v1-backup` before migration.
Migration preserves the effective old appearance, including omitted old defaults.
The obsolete `developer-tools.json` is no longer read; the local deployment removes
it only after a full profile backup. Playback/MOS settings, playlists, catalogs,
connection data and rundown caches are not changed by interface preferences.

## Resizing

Drag the Channels/list or list/sidebar boundary, or a handle between named
table columns. Utility drag/delete columns remain compact. A focused handle supports
Left/Right arrows (5 px) and Shift+arrows (20 px). Resizing does not invoke selection,
playlist dragging, transport or MOS commands.

Pane widths are shared by modes, while table widths are saved independently. Minimum
pane widths are 280 px Channels, 160 px sidebar and 458 px center (including Auto off and the CH gear). The displayed pane
sizes clamp to the current window without destroying the saved wider-window choice.
Table headers and bodies use one fitted template. Moving a boundary changes the
neighboring pair within their minimum widths, leaving the trailing edge fixed.
The final CH edge has no draggable handle. Saved widths fit into the available list
width when the window or sidebars change; no columns overlap the sidebar and no
horizontal scrollbar is shown. Factory reset restores the captured per-mode widths, fitted to the current pane.

## Separator line

The global thickness and color controls update all structural separator settings in
one operation. Individual sections remain editable afterward, and the global controls
show Mixed when their values differ. Separators include bars, panes, channel dividers,
list/sidebar rows, table header handles, Settings dividers and the footer. Borders on
buttons, timecodes, selection outlines, status indicators and the editor chrome are
independent. The footer owns the shared bottom divider; the last player does not add
another border against it.

## Channel status indicator

Each letter is followed by a read-only PLAYING/CUED/IDLE badge, while the existing
connection circle remains at the right. It consumes the existing PlayerState updates;
no extra polling or transport/MOS messages are introduced. Paused/stopped loaded
clips follow the current Cued state. An empty loaded ID remains Idle even when AMP's
cue-complete flag remains set after eject. When disconnected, the last-known state is
subdued and its tooltip identifies the connection condition.

Captured defaults are 27 px height, 102 px minimum width, 13 px text at weight 700, 8 px horizontal
padding, 8 px letter gap, 4 px corner radius and a 1 px border. Playing has green fill,
Cued yellow fill and Idle a transparent fill following the player background. The
**Channel status indicator** section exposes dimensions, typography and each state's
fill/text/border colors. Idle offers Match player background. The channel heading grows
to fit the badge. Four equal channel rows always share the available height. Vertical
padding, gaps and rail whitespace compress first; if necessary, content sizes scale
down to keep all four sets of controls visible. The obsolete preferred-height slider
is hidden; its saved value is retained without overriding automatic fitting.

## Playing transport and timecodes

**Transport buttons → Active transport BG** defaults to `#257954`. It fills Play
while connected and playing, or Pause while a loaded connected clip is cued/stopped.
Neither is highlighted on an idle or disconnected channel. The existing **Inactive
Play background** remains independent; Loop and Gang keep their own indications.

**Timecodes → Playing TC BG** (`#16492b`) and **Playing TC color** (`#75ff63`) apply
to both TC and REM while connected and playing. The playing background is opaque;
the existing opacity setting continues to apply to the nonplaying background. Labels,
borders and typography retain their existing controls. All three new colors apply
live, save automatically and participate in factory reset.

## Implementation and validation

Typed get/save/reset IPC keeps interface data separate from controller snapshots.
The renderer changes allowlisted app-shell CSS variables and per-mode column templates.
Editor and resize-handle keyboard input is isolated from playback shortcuts. Interface
styling remains independent of transport. Transport-state interpretation requires a
loaded ID before displaying Playing or Cued. Version 4.5.0 adds the separately documented
[Operator and OGP positioning workflow](operator-workflow.md).

Focused tests cover validation, migration/backups, automatic persistence, reset, retry,
layout bounds and status rendering. An isolated Electron harness uses the real renderer,
preload and preference store with mocked display snapshots and no production controller.
It checks both modes at three viewport sizes, pointer/keyboard resizing and alignment,
status transitions, editor persistence/reset, selected hover, footer and Logging layout.
The style editor does not send transport commands; interactive seeking is controlled by the channel rail.

In 4.5.1, buttons, dropdowns and text fields keep DOM focus without focus selection rings. Resize handles and the position rail retain their own keyboard cues; pending transport and channel status colors remain operational indications. Nonselected rows brighten their existing background on hover, while playing highlights and selected rows stay stable.
