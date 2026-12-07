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

## Recovery from published rundowns

From 4.5.5, a fresh item-bearing `roCreate`, full `roList`/`roReplace`, or accepted
story/element update checks configured-device VIDEO references against the local
catalog. Selected and background rundowns are covered. Partial edits use the
accepted merged story state; restoring an old offline cache or receiving
`roDelete` alone does not rebuild objects.

Missing references retain their original `objID` and explicit `objSlug`, falling
back only to the MOS item's `itemSlug` (the name supplied by this Octopus build).
Story titles, col17/col18, channel assignments, rundown READY flags and planned
durations never supply recovery data. Valid supplied timebase/revision and
author/date metadata are retained. Missing or invalid metadata defaults to VIDEO,
timebase 50, revision 1, recovery timestamps and empty authors. Recovery publishes
`mosObj UPDATED`, never a new UUID or `mosObj NEW`.

The entire missing-object batch is durably seeded as NOTREADY with duration zero
before duration callbacks or controller status observers can run. Readiness and
duration then use the same complete-current-inventory and positive-actual-duration
rules as new objects. The rundown/cache is already committed when those callbacks
run; synchronous duration responses cannot overwrite validated READY with an older
NOTREADY result. Subsequent inventory updates and ordinary ITEM feedback use the
recovered identities, including the first CUE/PLAY operation.

Existing records (including tombstones) are unchanged by recovery. A successful
unexpired DELETE receipt prevents a compacted object from being resurrected by a
stale rundown. Different historical object IDs referencing the same clip are
retained; duplicate-name rejection still applies to normal CREATE requests. A
missing ID with conflicting normalized clip names in one recovery batch is skipped,
as are empty names or invalid identities, without blocking other valid records.
Diagnostics identify skipped references. A failed save leaves the catalog's last
durable state intact and reports an error without rejecting the rundown; a fresh
accepted update retries missing seeds and any unfinished readiness publication.

Recovery is always enabled and has no REST/API, settings or UI dependency. Reconnect
and receive/reload or republish the relevant rundowns to rebuild a lost catalog.
Objects absent from received rundowns, including unused Media objects, are outside
this recovery scope. Existing unused objects are retained; no garbage collection is
performed. Keep full-profile backups: this feature restores referenced identities,
not lost playlists, settings, assignments, receipts or metadata omitted by Octopus.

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

Octopus must accept Element statuses for this device. For test rundowns that are
not marked ready to air, also enable **Accept status for slugs in not-ready
rundowns**. The user confirmed that enabling this DEV setting made CUE/PLAY/STOP
visible in the MOS column. An `roAck OK` alone does not prove Octopus retained
the status when its acceptance settings exclude that rundown.

From 4.1.2, successful cue/play commands commit the channel's player record,
target item state and ownership before publishing any MOS status, including the
previous owner's STOP/readiness during a handoff. `MosService` status publication
can synchronously notify the controller through its diagnostic/status observers;
those observers must see a coherent transition. Previously, the first CUE could
be immediately replaced with READY when the observer saw the old loaded path;
retrying succeeded because that path had then been updated. The same ordering
could temporarily replace PLAY with CUE. Focused integration tests exercise the
real AppController/MosService notification chain without connecting to hardware.
The existing AMP transport, LoopController and 2.x presentation are unchanged.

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

## Intentional MOS disconnect and normal close

The MOS Disconnect toggle shows **Updating Octopus Objects before MOS disconnect.
Please wait** while the existing connection sends final availability updates.
Confirmed normal app close uses the same operation with **before shutdown** in
the notice. Each notice closes automatically afterward, without another operator
action. Repeated requests share one operation, and connect requests cannot restart
the sockets during the wait. MOS Disconnect leaves Tria AMP/OGP, polling, playback
and tally running; normal app close stops those clients without issuing stop/eject
commands. Before closing MOS, both paths send ITEM **NOT READY** for
every valid use belonging to the configured MOS device across all active cached
rundowns, including background rundowns and repeated uses of one object. Offline
rundowns and other devices are excluded. The last published local channel is
retained in each update.

Both paths also publish `mosObj` with `objAir=NOTREADY` for every non-deleted
catalog object, including objects with no active rundown use. This updates the
separate Octopus `obj.objAirReady` badge, rather than only its per-use transport
status. IDs, names, durations and preferences are retained. Availability changes
are persisted through the existing catalog API and increment `objRev`, so a later
READY update has a newer revision. Deleted objects are never restored.

Obsolete queued statuses on both ports are discarded, with durable deletion
tombstones retained for replay. While disconnecting and afterward, inventory
snapshots continue to be cached but cannot restore READY; ordinary playback
feedback cannot publish CUE/PLAY/READY/STOP. New object mutations receive a retry
NACK during the final wait. The app waits up to two seconds total for both the
media (`mosAck`) and rundown (`roAck`) queues to drain, then disconnects MOS.
Normal close also flushes storage/logs and closes the application. An unavailable
port does not block updates through the other port. Missing sockets, connection
loss and timeout are logged with the undelivered count and cannot delay the
operation indefinitely.

Reconnect resets the guard, recalculates readiness from the current complete
inventory and positive actual durations, and republishes non-deleted objects when
the media socket connects. Without complete inventory, objects remain NOTREADY
and keep their cached duration until validation is possible. Repeated
disconnect/reconnect cycles work independently. Cue/play affect ITEM transport
status only, leaving a valid available object's READY badge intact. No files or
playlists are changed. A crash, forced termination or network loss can prevent
delivery of final updates; this mechanism does not provide crash detection.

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

The focused 4.5.5 checks add fresh-rundown recovery, original-ID persistence/restart,
partial selected/background updates, malformed/conflicting references, failed-save
retry, late and synchronous durations, first CUE/PLAY feedback, normal object
operations, Content Sync and intentional-disconnect suppression. Package validation
uses isolated state and no production transport or Octopus database writes.

On 2026-11-30, a standalone 4.1.0 MOS-service harness passed bounded live DEV
create, duplicate rejection, same-ID rename and device-aware delete exchanges.
The temporary object was removed and compacted; the two pre-existing objects
were unchanged. The harness used private persistence, instantiated no Tria client
and sent no ITEM statuses or rundown edits. This verifies Octopus metadata exchange,
not hardware playback. Local wire evidence is excluded from publication.
