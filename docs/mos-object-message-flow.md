# MOS object message flow

Version 4.1.0 selectively ports the object workflow from 3.1.0 (`f3e4889`) onto
the cleaned 4.0.0 baseline (`2eb3fc2`), built from 2.1.3 (`969c428`). Story custom
columns and titles never supply clip IDs or channel assignments.

## Catalog and media exchange

1. An Octopus operator creates a VIDEO placeholder on the configured MOS device.
   Name / `objSlug` is the Tria clip ID. Planned duration is not proof of media.
2. Octopus sends `mosObjCreate` on the media connection. The service rejects an
   empty or active duplicate normalized name with a `mosAck` NACK.
3. An accepted request persists the object and receipt, replies with `mosAck`,
   then publishes `mosObj NEW`. Its immutable `objID` uses the existing
   `ABSMOS-<uuid>` contract, including when the configured device is DEV.
4. A complete current Tria inventory plus positive actual duration gives
   `objAir=READY`; otherwise the initial result is `NOTREADY` with `objDur=0`.
   Online clips with unknown duration request a prioritized AMP duration query.
5. `mosReqObjAction UPDATE` changes the Name without changing `objID`. Readiness
   is reevaluated for a changed clip ID. Unchanged readiness/duration is quiet.
6. Device-aware DELETE atomically persists a tombstone and receipt, ACKs the
   request and publishes `mosObj DELETED`. The full record is compacted only after
   its acknowledgement. Small request receipts expire after 30 days.

Repeated requests replay their original ACK/result after reconnect or restart.
Outgoing media and ITEM messages use independent ACK queues with three attempts.
On reconnect, pending deletes and current item feedback are reasserted. On restart,
catalog and deletion state are restored before new inventory can change readiness.
Content Sync (`mosReqAll`) returns active persisted objects in `mosListAll`.

Removing an object from a story does not delete the reusable catalog entry.
**Delete in Octopus only** does not notify this app; Content Sync can restore that
object. Tria inventory disappearance changes readiness after a complete refresh,
never deletes MOS objects. Tria-only clips, proxies and thumbnails are not published.

## Inventory and duration trust

`MosInventoryBridge` adapts the preserved 2.1.3 inventory without replacing its
provider, reconnect or rendering behavior. MOS completeness requires a requested
Tria connection, a finished non-stale scan and an identified provider. Partial,
timed-out and cached snapshots cannot mark the entire catalog offline.

Some investigated Tria AMP enumerations report an empty folder despite populated
OGP inventory. An empty AMP fallback after a populated OGP baseline for the same
server/folder is therefore incomplete for MOS. A subsequent valid empty OGP list
is authoritative and can mark media unavailable. New creates also reject stale
cached readiness; existing catalog readiness is retained until a complete scan.

AMP still supplies durations. MOS duration is
`round(Tria duration frames × objTB / configured frameRate)`. No READY state is
published before a positive duration is known. Tria command IDs keep their exact
inventory spelling, including boundary spaces; names are normalized only for
matching and catalog uniqueness.

## Rundown intake and runtime ownership

The parser accepts `story.item` and `storyBody.storyItem`, filtering their `mosID`
against the configured device case-insensitively on full snapshots, story edits,
element actions and background caches. Partial story edits that omit item data
preserve cached items. Stories without matching objects create no Newsroom rows.

Each use has runtime identity `(roID, storyID, itemID, objID)`. Duplicate stories
and repeated uses of one catalog object have independent assignment, loop and
playback state; readiness/duration remain shared catalog properties. Multiple
objects in one story work independently and show a warning because the operational
convention is one object per story. Skipped-story visibility remains configurable.

`NewsroomController` owns this runtime state through a narrow host adapter. It
calls the existing AMP client and LoopController: cue preferences wait for matching
loaded-ID and Busy clearance, confirmations use authoritative feedback, and inline
loop rendering keeps the 600 ms settling behavior. Reassigning/removing a pending
item cancels obsolete loop work without sending stop/eject. Manual cue/play
releases MOS ownership, including for the same clip. Matching channel feedback
alone never claims an uncued MOS item. Direct player controls follow the current
owner. This does not change Manual transport or on-air guard policy.

The controller owns A-D assignment. Incoming Octopus `itemChannel` is ignored;
repeating the selected channel's assignment shortcut clears it. Version 4.1.1
restores the 2.x six-column presentation: transport state and assigned channel
are labels, with cue/play and assignment operated through the existing shortcuts.
The Ready/MOS columns and inline action buttons are removed. Per-use commands cross IPC with an
explicit runtime target. Newsroom update patches use `runtimeID`; catalog patches
use `objID`; incoming story collections remain keyed by `storyID`. Memoized rows
and the existing revisioned AppUpdate stream keep incremental rendering.

## ITEM feedback

The sequence below describes the implemented protocol contract. The user's
reported missing live Octopus transport-state feedback is pending a separate
investigation; the 4.1.1 UI fix does not change MOS transport logic.

Every active cached rundown receives ITEM-only `roElementStat` with `roID`,
`storyID`, `itemID`, `objID`, status and assigned `itemChannel`. The UI displays
one selected rundown. Idle status is READY or NOT READY; explicit operations
produce CUE/PLAY; playback exit produces STOP followed by stable readiness.
Catalog exchange works even without an activated rundown; ITEM feedback needs
real rundown/story/item IDs. Repeated unchanged feedback is suppressed.

The controller does not originate STORY/rundown statuses, `roReadyToAir`,
`roItemStat`, column writes or on-air actions. Clearing a channel sends explicit
`<itemChannel/>`. The tested Octopus build acknowledges it but can retain its old
display label. No story replacement or legacy-column fallback is used to clear it.

## Persistence, diagnostics and validation

`mosMediaState` stores schema-2 objects and request receipts together. Existing
3.x data is reused; `mosObjectCatalog` is read only if no authoritative
`mosMediaState` key exists, preventing deleted objects from being resurrected.
`mosItemState` retains real per-item assignments and loop preferences. Archived
`retiredOctopusWorkflow` / old per-story overrides are never translated. Manual
playlists, connection settings, offline rundown caches and other runtime files
stay intact. Back up the complete user-data folder before replacing program files.

Application, AMP/openGear and MOS each have Off/Normal/Debug levels. Raw traffic
requires that protocol's Debug level; writes retain the 2.1.3 ordered asynchronous
buffer and shutdown flush. Application Off / AMP Off / MOS Debug isolates MOS XML.

Offline coverage includes catalog receipts/tombstones, retries, Content Sync,
restart, configured-device parsing, partial edits, duplicated uses, ownership,
inventory completeness, durations, patch identity and the preserved transport,
inventory, Manual assignment, loop and connection regressions. The rendered loop
check covers both Manual and Newsroom pending/settling/click behavior.

On 2026-11-30, a standalone 4.1.0 MOS-service harness passed bounded live DEV
create, duplicate rejection, same-ID rename and device-aware delete exchanges.
The temporary object was removed and compacted; the two pre-existing objects
were unchanged. The harness used private persistence, instantiated no Tria client
and sent no ITEM statuses or rundown edits. This verifies Octopus metadata exchange,
not hardware playback. Local wire evidence is excluded from publication.
