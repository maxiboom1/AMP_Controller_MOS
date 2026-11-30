# MOS Object-Only Message Flow

AMP Controller MOS 3.0.6 uses MOS objects as the only bridge between Octopus stories and TRIA clips. Story custom fields are not read or written.

## Required Octopus configuration

- The device IDs must match the controller settings: for example `mosID=DEV` and `ncsID=OCTOPUS` for development. ABSMOS remains the default configuration.
- Enable the controller's **Reply to heartbeats**. An unanswered Octopus heartbeat can delay subsequent messages until the connection times out/reconnects.
- Placeholder creation must be enabled for public `VIDEO` objects.
- `Default objAir is READY` must be disabled.
- Object Name / `objSlug` is the editable TRIA clip ID shown in Story Clips.
- Channels `A`, `B`, `C`, and `D` must exist in Octopus System Setup.
- `allowMosObjCreate`, `useMosObjCreate`, and `defaultMosObjCreate` must be enabled. Autocreate must be disabled and the creation naming pattern left empty.
- Enable **Script Config -> Advanced -> Using plugin-less MOS create** for the native pencil action when the device has no ActiveX/HTML5 plugin. The user's per-device Create media right is also required. This script setting can be locked by the administrator; the MOS device's creation settings and shortcut number do not override it.
- The meaning of every ABSMOS status (`NOT READY`, `READY`, `CUE`, `PLAY`, and `STOP`) must be `None`. Status colors can still be configured. In particular, `PLAY` must not have an on-air meaning, or Octopus may gray earlier stories and advance its rundown presentation.

## Placeholder creation

1. An Octopus user creates a VIDEO placeholder on the configured device and enters the TRIA clip ID as its Name / `objSlug`. With plugin-less MOS creation enabled in Script Config, Story VIDEO/VTR element -> pencil -> **Create on DEV** opens the native MOS object dialog with DEV preselected. This menu/dialog path was verified on 2026-11-30. The alternate path is pencil -> **Browse** -> **Action / New**, select DEV, enter name and duration, then OK. After creation in Media, select **Use** to attach the object to the story.
2. Octopus sends `mosObjCreate` on the media connection.
3. The app normalizes the clip ID and rejects an active duplicate with a `mosAck` NACK.
4. For an accepted request, the app creates an immutable `objID` in the form `ABSMOS-<uuid>`, persists the object, and replies with `mosAck`.
5. If a matching online clip already has a positive duration in the complete TRIA snapshot, the app publishes `mosObj NEW` with `objAir=READY` and converted `objDur`. Otherwise it publishes `NEW/NOTREADY/0`, prioritizes the AMP duration request for an online clip, and publishes `mosObj UPDATED` when duration becomes known.
6. Octopus places that object in a story item. Editing the Name later changes `objSlug`; it does not change `objID`.

## Rundown intake

Octopus sends rundown messages on the upper connection. The app parses only story items whose `mosID` matches the configured controller MOS ID (case insensitive). This applies to full rundowns, story edits, element actions, and background cached rundowns. Before 3.0.6, intake incorrectly filtered every device against ABSMOS, hiding DEV items. Stories with no matching object items produce no controller rows. Each matching item gets an independent runtime identity based on `(roID, storyID, itemID, objID)`, so multiple objects in one story and duplicated uses of one object can be controlled independently.

Incoming `itemChannel` values are ignored. The controller owns A-D assignment and republishes its assignment after rundown refreshes or reconnects. An unassigned item is sent with an explicit empty `<itemChannel/>`, but the tested Octopus build ACKs this message without clearing its last displayed channel. The supported clearing mechanism remains an [open question for Octopus](questions-to-octopus.md).

Media exchange does not depend on rundown activation. An object created while its lineup is inactive still receives its immutable ID and media readiness. ITEM feedback begins only after Octopus activates and sends a rundown with `roID`, `storyID`, and `itemID`. The app tracks every MOS-active rundown for feedback while the UI continues to display one selected rundown.

## Inventory and readiness

From 3.1.0, the controller supplies the configured Working folder from the complete OGP/openGear `explorer.raw_clip_list` on TCP 5254. AMP remains responsible for durations and transport, with inventory fallback when OGP is unavailable. Only a validated current baseline is published as complete; cached/stale, partial, timed-out reads and empty AMP fallback after a populated OGP baseline cannot trigger mass offline updates. See [Tria configuration](tria-amp-configuration.md#ogp-operation-in-310).

The MOS service receives inventory snapshots with explicit `loading` and `complete` state. It never marks a cached object offline from an empty or incomplete refresh. Once a full snapshot completes, it resolves each persisted object's `objSlug` against the current TRIA inventory:

- Missing clip or unknown duration: publish `mosObj UPDATED` with `objAir=NOTREADY`, plus ITEM `roElementStat` status `NOT READY`.
- Available clip with a valid duration: convert duration with `round(TRIA frames × objTB / configured frameRate)`, publish `mosObj UPDATED` with `objAir=READY` and the computed `objDur`, plus ITEM `roElementStat` status `READY`.

The app never reports READY before a positive duration is known. Unchanged object and item feedback is suppressed.

## Operator and playback feedback

Cue and play commands act on one runtime item, not every story using the same object or clip. The app sends only ITEM-level `roElementStat` containing `roID`, `storyID`, `itemID`, `objID`, status, and the assigned `itemChannel` when present.

The status sequence is:

1. Stable `READY` or `NOT READY` while idle.
2. `CUE` after the controller cues that item.
3. `PLAY` while that item owns the active channel playback.
4. `STOP` when playback exits, followed by the stable `READY` or `NOT READY` state.

The app does not originate `roReadyToAir`, STORY-level status, rundown status, `roItemStat`, or any on-air action. Protocol ACKs for messages received from Octopus do not alter controller state.

## Duplicating a story or object use

Octopus normally reuses the same immutable `objID` when a story containing an object is duplicated. The new story/item IDs create a separate controller runtime. Each use has its own channel, loop, and playback state. Catalog readiness and duration remain shared because they describe the same media object.

## Catalog ownership, delete, restart, and Content Sync

- Octopus initiates CREATE, UPDATE, and DELETE. The app never creates objects merely because a clip exists on TRIA.
- `mosReqObjAction UPDATE` edits the persisted object metadata while preserving `objID` and immediately reevaluates the new slug.
- A device-aware `mosReqObjAction DELETE` is ACKed, atomically persists a tombstone and request receipt, and publishes `mosObj DELETED`. The full object is compacted after Octopus acknowledges that message; a small idempotency receipt remains for 30 days.
- Repeating the same request after a reconnect or crash replays its original ACK/result rather than creating another object.
- Removing a story reference does not delete the reusable Media object. It remains until an operator performs device-aware Delete.
- **Delete in Octopus only** is unsafe for routine cleanup because no request reaches the app; a later Content Sync can restore the still-cached object.
- On restart, the app restores the catalog and pending tombstones, waits for authoritative inventory before changing readiness, retries unacknowledged deletes, and reasserts active-rundown ITEM feedback.
- `mosReqAll` is answered with `mosListAll` containing active persisted objects in this controller's catalog only.

TRIA-only clips are not added to the Octopus Media list in 3.1.0. Inventory disappearance changes readiness after a complete refresh but does not delete MOS objects. Thumbnails/proxies and full TRIA-to-Octopus Media publication remain deferred.
