# Planned 4.2.0 UI requirements

Captured from the operator's request on 2026-12-02. This is a design checkpoint,
not an implemented or released version. The current runnable application remains
4.1.4. Begin with an adjustable channel-widget preview; do not implement the
application layout or connect the proposed slider to AMP during this checkpoint.
On 2026-12-04 the operator requested retaining their selected channel values,
reducing TC font weight, and extending the adjustable preview to the full UI.
This remains a design-only checkpoint.
The next checkpoint is documented in [the implementation plan](ui-4.2.0-implementation-plan.md).
It recommends live read-only progress in 4.2.0 and interactive seeking separately;
no application implementation has started.

## Overall layout, for later implementation

- Remove the Manual/Newsroom switch from the top application bar. Keep both modes;
  its eventual replacement location is not decided by this request.
- Add a thin bottom separator to the top application bar.
- Treat the next bar as one horizontal block with three aligned sections:
  channels, playlist headers, and inventory/MOS rundowns.
- Remove the middle section's Newsroom lineup-name/refresh strip. Put the list's
  column headers there instead (Item, Story, Clip name, Loop, Cue/Play, Ch as
  appropriate to the mode).
- Give that entire second bar one continuous bottom border. Do not construct the
  shared separator from independent panel borders at different vertical positions.
- Do not move/remove other refresh actions or replace Manual/Newsroom behavior
  while exploring this channel widget.

## Channel widget

- Remove the dark letter box, its outline and left green line. Show just A/B/C/D
  at the top left, with equal top and left padding.
- Remove the extra AMP channel text such as Vtr1. Preserve the existing connection
  circle and its size/colors.
- Reduce the top channel section's height by approximately 30–40%.
- Preserve the clip-name section. An uncued channel explicitly shows **No clip**.
- Keep TC and REM visible in both loaded and empty states. An uncued channel
  shows **--:--:--:--** in each field.
- Put TC/REM labels beside their timecodes on the same line, reducing field height.
  Make their background less opaque than the current near-black blocks.
- Add a transport-slider block below the timecodes. Its outer edges align with
  the left edge of the TC field and the right edge of the REM field.
- The proposed slider is appearance only: no seek commands, AMP wiring, playback
  changes or timecode manipulation. The preview may adjust the thumb's displayed
  position to explore its styling.
- Existing transport controls remain context in the preview; this request does
  not authorize changing their playback behavior.

## Adjustable preview

Expose component-specific design controls for preview state (No clip/Cued/Playing),
channel letter, connection state, colors, backgrounds, text sizes/weights, padding,
spacing, dimensions, timecode background opacity and slider appearance. Show the
app's current dark theme and realistic clip text in both the focused channel
preview and a full-window preview with all four channels.
Changes in the preview are design choices, not writes to the application profile.

Initial proposals from 2026-12-02 (superseded by the selected values below):

| Property                               | Initial proposal                                    |
| -------------------------------------- | --------------------------------------------------- |
| Channel width / minimum height         | 360 / 224 px                                        |
| Channel padding / section spacing      | 10 / 8 px                                           |
| Top channel section                    | 26 px, down from 42 px (38% reduction)              |
| Plain channel letter                   | 20 px, bold                                         |
| Clip-name text                         | Existing 16 px                                      |
| TC/REM value / label                   | 15 / 11 px, on one line; values fit available width |
| TC background                          | #1a1a1a at 25% opacity over the channel background  |
| TC padding                             | 5 px vertical, 8 px horizontal                      |
| Slider rail / thumb                    | 4 / 12 px                                           |
| Channel idle/cued / playing background | #2f2e34 / #26332e                                   |

The interactive conversation preview is deliberately outside the application's
source/build and has no network or device connection. Confirm the design through
iteration before implementing 4.2.0; retain the established MOS/AMP/OGP foundation.

## Selected values retained on 2026-12-04

The initial channel-only choices are listed below. The only requested follow-up
font change was TC/REM weight from 600 to **400 (regular)**, with an adjustable
weight control added to both previews. Later full-window edits supersede width
and colors as described in the planning checkpoint below; the latest authoritative
values are in [ui-4.2.0-design-values.json](ui-4.2.0-design-values.json).

- Preview sample: channel C, Playing, Connected.
- Channel frame: 360 px wide, 224 px minimum height, 10 px equal padding and
  **16 px section spacing**; existing idle/cued and playing background colors.
- Channel header: **24 px** high; 20 px white letter with **400 regular weight**.
- Clip name: 16 px, #eeeeee.
- TC/REM: 15 px, **#4BB83F**, **400 regular weight**; 11 px labels, 25% background
  opacity, 8/5 px horizontal/vertical padding, **4 px radius**, 8 px field gap.
- Slider: 4 px rail, **13 px thumb**, **25 px block height**, position 0; retained
  track/fill/thumb colors. It remains appearance only.
- Transport buttons: **33 × 26 px**, **4 px gap**, retained colors and 4 px radius.

## Full-window preview

Carry those shared channel styles across A–D. Include the app bar, the single
shared section bar, appropriate Manual/Newsroom playlist headers and sample rows,
inventory/MOS rundown sidebar, and footer indicators. Offer host design controls
for preview mode, pane dimensions, bar heights and colors, table rows/selections,
sidebar and footer styling. Preview-only selection of rows and modes stays local.

There is no Manual/Newsroom switch in the top bar; mode selection in this design
exercise is a preview control outside the depicted application. Its in-app
placement was subsequently confirmed for the implementation plan below. The Newsroom lineup-name/refresh strip is
removed from the middle header; the source/sidebar refresh stays in the right
section. At desktop width the three header sections align with the three content
panes under one continuous bottom border. Smaller conversation widths reflow the
preview to keep controls and text readable, without changing selected desktop
dimensions. Refresh, transport, connection and slider controls do not contact
devices. No production UI, executable, settings or playback logic is changed.

## Latest full-window edits and implementation planning

The later full-window submission selects sample channel B, 320 px channels,
#131816 idle/cued backgrounds, #191A24 channel/pane dividers, #1D1D25 playlist-row
separators and #008E63 selection outlines. Other selected channel values stay
unchanged, including green 15 px TC/REM with weight 400. Application bar, sidebar,
list and footer values are now retained alongside channel values in the JSON.
Sample channels/modes are demonstration data, not startup playback defaults.

The operator explicitly chose a **compact Manual/Newsroom dropdown in the second
bar's Channels section**. This resolves the earlier placement question.

The implementation plan recommends UI plus live read-only position feedback for
4.2.0. This is a proposed extension to the appearance-only slider scope; interactive
seek commands remain deferred. The proposal does not authorize application code
changes or live transport tests by itself. Runtime version remains 4.1.4.
