# Planned 4.2.0 UI requirements

Captured from the operator's request on 2026-12-02. This is a design checkpoint,
not an implemented or released version. The current runnable application remains
4.1.4. Begin with an adjustable channel-widget preview; do not implement the
application layout or connect the proposed slider to AMP during this checkpoint.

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
spacing, dimensions, timecode background opacity and slider appearance. Show one
channel at a time with the app's current dark theme and realistic clip text.
Changes in the preview are design choices, not writes to the application profile.

Initial proposals, awaiting the operator's styling choices:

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
