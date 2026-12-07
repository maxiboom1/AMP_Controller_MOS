# Operator workflow and OGP positioning

Version 4.5.4. The controls below apply to both Manual and Newsroom; assignments remain controller-owned. There is no Octopus custom-column interpretation or writeback.

## Playlist and channels

Startup selects Newsroom. Empty states span every fitted column. Accepted playlist Play selects the next displayed row, without cueing it; the last row stays selected and inhibited/failed Play does not advance. Channel Play never advances selection.

Each channel has a bottom-right Gang chain toggle. Membership starts off and is not saved. A Play click on an enabled member, or that channel's Play shortcut, sends independent AMP Play commands to the already-loaded ready members. Empty/disconnected/unconfirmed channels and pending loop/seek operations are skipped and reported. The group does not load clips, synchronize timecodes or promise frame-locked starts. Playlist Play, cue, pause, eject, loop and seeking are not ganged. Native persistent Tria gang settings are not changed.

**Tria Explorer Chain is a separate server setting.** Keep it off on channels that require independent OGP seeks. Ross documents that Explorer Chain duplicates transport commands, including positioning, between its members; see [Channel Transport Control](https://help.rossvideo.com/tria-uhd/Topics/Operation/Server/Transport/Transport.html). Both C/D native `ganged` flags were enabled during the reported linked OGP movement. Disabling those flags restored independent operation without changing the controller's Gang membership. The app neither enables nor clears native Chain automatically.

Settings → Shortcuts adds channel Play A–D, initially F1–F4. Existing custom shortcuts win over new defaults; a conflicting new default is left blank. New duplicate bindings are suppressed. Auto off defaults to **O** (`KeyO`) and toggles the selected Manual/Newsroom item’s hold flag without sending transport commands; an existing conflicting binding is preserved and leaves the new default unassigned. Backspace/Delete clears a channel binding. Editing, modal dialogs, sliders, resize handles and repeated transport keydown events cannot trigger channel Play.

## Operator settings

Settings → Operator contains:

- **Auto-cue next clip on end**, initially off. Delay defaults to 2 seconds, with 0–120 seconds allowed.
- **Color playing items**, initially off, and a color picker (factory color `#1d3a37`). Playing-row backgrounds retain selected outlines and warning priorities.

Auto-cue only follows an explicit owned Play operation in the currently displayed list. Actual transport playing feedback arms the session; a fresh stopped-at-end position and confirmed repeat-off state schedule its delay. An accepted Play command or ACK alone is insufficient. The next ready item assigned to the same channel is cued, never played. Offline, skipped, unassigned and unknown/zero-duration targets are bypassed. There is no wraparound.

The **Auto off** column's green stop button means **hold after this item**: it blocks continuation after that source finishes. It does not exclude the item as a future cue target. The default is off. Manual items and individual Newsroom MOS uses persist their holds independently, including unassigned items with loop off.

Manual intervention (including pause/seek/eject), disconnect, source reassignment/deletion, ownership loss, loop on/unknown/pending after play confirmation, disabled automation, or mode/rundown changes cancel pending automatic work. A new cue does not create a playback session. A channel Play/Gang action can arm an existing explicitly owned item; matching clip names alone do not establish ownership. Live list order/readiness/assignment is checked again when the delay expires.

## Bulk assignment

The CH heading gear opens Auto-assign for the displayed list. Choose at least one channel. The app cycles in A–D order through the chosen pool and restarts from its first channel on every Apply.

**Fill empty only** starts unchecked. **Skip cued clips** and **Skip playing clips** start checked and are independent. The optional exclusion is a literal case-insensitive substring of the clip name. Excluded/protected rows retain their assignments and consume no cycle position. **Start from selected line** is initially unchecked. When checked, assignment starts at the captured selected row and proceeds downward, leaving rows above untouched. Excluded/protected rows still consume no cycle position. With no selection the option is disabled; the backend rejects missing or changed start selections. Cancel does nothing. A changed list context, order, item state or assignment invalidates the captured batch; reopen the dialog to refresh it.

If protection is unchecked and an active assignment actually changes, its row becomes idle and releases the old association. The loaded hardware clip keeps running/cued unchanged; later actions use the new assignment. Equal assignments are unchanged rather than toggled off. Automatic work tied to the released association is cancelled.

## Positioning and confirmation

Drag a channel's rail to preview a clip-relative TC. Release performs one OGP transaction: write speed zero, require fresh matching-clip stopped feedback, write native position, then require fresh matching-clip stopped-position feedback. Escape/pointer cancellation sends nothing. Keyboard arrows/Home/End preview and Enter seeks. Targets clamp to frame 0 through duration minus one. The normal arrow cursor remains over the rail. After submission, the thumb holds the requested frame through pending capability changes and delayed IPC/update delivery; it hands off only to the matching confirmed position snapshot. A failed/cancelled request returns to actual feedback, and a 2.5-second display watchdog prevents a lost update from retaining an invented position. The hardware transaction deadline remains two seconds. In 4.5.3 the common IPC wrapper returns the typed seek outcome to the preload instead of discarding it. Successful delivery has no fixed UI waiting period: the hold ends as soon as the matching confirmed snapshot is rendered. Missing/malformed outcomes release the local target immediately and notify the operator; failed outcomes and promise errors clear it without an unhandled renderer exception. Confirmation for another channel, clip or target is rejected. The 2.5-second display watchdog remains a last resort for a missing snapshot, rather than the normal completion path. There is no AMP seek fallback or automatic resume. Pause/eject/disconnect can cancel a pending seek; competing cue/play/loop actions are inhibited while it is pending.

**Rewind to Start** is the first transport button on each channel. It invokes the same guarded OGP operation at frame zero and leaves a playing or cued clip stopped/cued. It is unavailable under the same conditions as seeking, cancels automatic continuation, retains loop preference/MOS ownership and never fans out through Gang.

Play uses the active transport background while connected and playing; Pause uses it for a connected loaded clip that is cued/stopped, including a fresh cue. Idle/disconnected channels have no active transport fill. The Interface editor exposes the active background and playing TC/REM background/text colors.

Positioning requires confirmed loaded identity and positive cached AMP duration. Loading another clip invalidates its cached positioning capabilities/length; a coalesced `param-request` for `mira.channel` obtains a coherent fresh clip/length descriptor and re-enables the rail. A read-only live probe confirmed this table descriptor on the installed Tria. Refresh is event-driven, without periodic position metadata polling. OGP must advertise writable `mira.channel.<index>.speed` and `.position`, including the current position constraint. Native STRUCT_ARRAY tables declare shared field metadata on row zero; later rows omit repeated descriptors. The parser resolves shared writability for A–D, honors explicit per-row read-only overrides and never copies row zero’s clip, position or native length into other rows. Indexed value-only feedback cannot invent missing capabilities. Supported conversion is one or two native units per display frame (frame/field counting). A one-unit conversion requires equal lengths. For two units/frame, the AMP duration must equal the exact floor or ceiling of native length divided by two; this allows only the single-native-unit remainder of an odd length, rather than a floating-point tolerance. For example, native length 2065 is compatible with AMP duration 1032 or 1033 frames. Other mismatches, unknown lengths, nonpositive or noninteger counts remain read-only. The AMP whole-frame range remains 0 through duration minus one; an extra trailing half-frame does not add another slider frame. Every converted target must be below the native exclusive maximum. A shorter length update that invalidates a pending target cancels it before any position write. Native position is clip-relative, so no imported source-start-TC offset is added. One bounded transaction runs per channel; the total confirmation deadline is two seconds. Clip changes/disconnect invalidate pending work and stale feedback cannot complete it. Failure is reported; playback is never resumed to recover from failure. On-air protection retains its established visual-warning behavior.

Protocol provenance: Ross [OGP quick start](https://documentation.rossvideo.com/files/Manuals/Video%20Servers/Mira/DashBoard%20Abekas%20OGP%20Quick%20Start%20Guide.pdf) and the bundled `com.rossvideo.abekas.ogp.server_1.0.0.202107281559.jar`/`com.rossvideo.gear_5.0.0.202107281559.jar`. `JsonDeviceLink` defines bidirectional `value` messages; native Channel/PanelInterface implement writable speed/position, `mira_goto2`, and remaining as position-maximum minus position minus one. The adapter uses advertised clip length rather than guessing whether a native unit is a field or display frame. The public request carries an exact clip ID and display-frame target; pending transactions, per-channel confirmation revisions and Gang state are runtime-only. A confirmation revision travels with the affected player rather than forcing all channel cards to redraw on every global snapshot update.

## Architecture and acceptance

`OperatorController` owns end-cue sessions/timers behind injected list, player, ownership and cue adapters. Shared pure helpers validate Operator settings, shortcut defaults and assignment plans. AppController coordinates existing AMP, LoopController and MOS ownership; NewsroomController persists per-use holds and publishes coherent item status. OGP framing/inventory/repeat remain intact; positioning parsing and transaction lifecycle are separate modules. Renderer IPC conveys current mode/rundown, seek intent and validated batch intent. Styles remain in the existing independent appearance profile.

Offline validation includes the real main IPC wrapper and preload return path, success/failure propagation and ordinary command reply suppression. A separate isolated Electron test exercises that wrapper with the real preload and renderer, checking prompt target release and invalid-reply recovery without hardware connections. Other focused checks cover transaction order/timeout/stale data, exact IDs/frame-field conversion, Gang isolation, fake-time end-cue cancellation, current-list assignment protections/persistence, and actual renderer interactions/layout. No production transport or full regression cycle is part of this verification.

### Channel A hardware check — 2026-12-05

The operator authorized the currently loaded channel A clip on the configured Tria. Its cached duration is 00:00:44:10 (1,110 display frames at 25 fps); its final frame is 44:09. The native position maximum is 2,220, confirming two native units per display frame. Initial native gang and repeat were both zero.

Beginning (display frame 0/native 0), middle (555/1110), last frame (1109/2218), and a seek from confirmed Playing to 277/554 all passed fresh indexed OGP readback. Playing was confirmed by speed 100 and advancing position; after seek, speed stayed zero and position stayed fixed. Native repeat remained zero throughout. The clip was left cued at its beginning. The audit contains 13 writes, all to channel A speed/position, with no transport writes to B–D and no load/eject/MOS commands. This verifies native readback rather than an independently inspected video monitor.

The first stop confirmation attempt correctly timed out before issuing position: Tria silently ignores a bare mira.channel.0 value request. The fix reads the mira.channel array with element true and index 0. The successful test and regression fixture use that real response shape. Existing repeat/inventory/AMP modules are preserved.

The operator confirmed every available clip starts at 00:00:00:00. The live acceptance therefore covers the current zero-based library. A nonzero-source-TC fixture was unavailable and remains untested; native position requests deliberately contain no source-TC offset. Loop-on was not changed or exercised live; repeat-off was retained, and offline transactions never write repeat preferences.

Do not launch the normal controller's multi-channel Connect sequence for isolated acceptance: its existing initial eject behavior affects all channels. The hardware harness used the compiled OGP client alone with the operator's preloaded clip, verified clip identity/native gang before every action, and read the actual native clip length. Future tests require an operator-designated free channel/clip window.

### Four-channel hardware check — 2026-12-07

The operator explicitly authorized cueing four different clips and testing every slider on the configured Tria. The installed **4.5.4** app was used for the final cues, channel Play clicks and mouse drags; a separate read-only OGP observer checked actual per-channel feedback.

| Channel | AMP duration at 25 fps | Native length |
| ------- | ---------------------- | ------------- |
| A       | `00:00:44:10`          | 2220          |
| B       | `00:00:36:05`          | 1810          |
| C       | `00:00:41:07`          | 2065          |
| D       | `00:00:40:00`          | 2000          |

Exact clip IDs are retained in the local acceptance evidence.

The reported C/D coupling came from native `mira.channel.2.ganged=1` and `mira.channel.3.ganged=1`, while the controller's own Gang buttons were off. Setting just those two native flags to zero left clip identities, positions, stopped state and repeat unchanged. Subsequent C and D seeks in both directions affected only the requested channel. This configuration correction requires no new runtime release.

Fourteen slider transactions passed: three each on A/B and four each on C/D. Targets covered the beginning and multiple interior positions, including about 90% on D. Every channel was also played and then stopped by dragging its slider. Fresh native reads verified the other three channels' clip IDs, speeds and positions stayed unchanged after each move. All four rails remained draggable, and settled UI positions matched hardware readback without observed snap-back. No seek failure or display-confirmation timeout occurred.

The application log contains 28 transport writes for those seeks: one speed-zero write and one position write per transaction, each addressed to the intended channel. Stop-write to confirmed stopped-position latency was **6-94 ms**, averaging **51 ms**. These are live main-process/hardware confirmation measurements, separate from desktop automation and screenshot capture time. There was no fixed 1.5-second confirmation hold.

All four clips were left cued/stopped at position zero. Repeat remained disabled on A/B and enabled on C/D. Native Chain remained off on all four, the original rundown selection and shortcut bindings were restored, and temporary AMP/OGP Debug logging returned to Normal. The read-only observer was disconnected. Evidence remains local in the worktree's `.tools/four-channel-native-gang-fix.json` and `.tools/four-channel-live-acceptance.json`, with the daily application log. No full regression cycle or independent output-monitor inspection was performed; source timecodes remain zero-based as confirmed by the operator.

Use the running controller for future multi-channel checks. An additional AMP control connection can displace its existing channel sessions; a separate OGP observer can obtain read-only verification without doing so.
