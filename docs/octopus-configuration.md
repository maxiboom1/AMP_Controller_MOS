# Octopus configuration

These settings support the MOS-object workflow in AMP Controller 4.1.4. Existing
saved DEV settings take precedence over the repository's ABSMOS defaults.

## DEV identity and connections

| Setting                            | Value         |
| ---------------------------------- | ------------- |
| mosID                              | DEV           |
| ncsID                              | OCTOPUS       |
| Octopus server                     | 192.168.10.13 |
| Controller device address          | 192.168.10.25 |
| Media/lower TCP port, both sides   | 10530         |
| Rundown/upper TCP port, both sides | 10531         |
| Object type                        | VIDEO         |

Enable Octopus **Send and receive messages in UTF8** and controller **Reply to
heartbeats**. This preserved 2.1.3 transport uses UTF-8; the reverted UTF-16 option
is not part of 4.x. Both media and rundown directions need reachable listeners.
Partial/yellow connection alone does not confirm object exchange. Do not modify
the production ABSMOS device while working on DEV.

## Creation in a story

- Enable **Allow MOS object create**, **Use MOS object create** and **Default MOS
  object create** for public VIDEO placeholders. Enable Content Sync / `mosListAll`.
- Disable **Autocreate** and leave the automatic naming pattern empty. The operator
  supplies the Tria clip ID as Name / `objSlug`; existing objects can be reused.
- In **Script toolbar -> Config -> Advanced**, enable **Using plugin-less MOS
  create** when no ActiveX/HTML5 plugin is installed. This is separate from the
  device's Placeholders tab and can be administrator-locked. The user's per-device
  Create media right must also permit DEV. A shortcut number or restart alone
  does not expose the pencil action.

Open a story VIDEO/VTR element and select pencil -> **Create on DEV**. DEV should
be preselected in the native dialog. Enter the exact Tria clip ID as Name and a
planned duration, then confirm. The existing DEV pencil menu/dialog was verified
during 3.x configuration; 4.1.0 does not change the script configuration.

The alternate path is pencil -> **Browse** -> **Action / New** -> DEV. After
creating an object in Media, select **Use** to attach it to a story. Reuse objects
through Name search or Browse; creating an active duplicate clip name is rejected.
Creating metadata does not create a media file on Tria.

## Readiness and status display

- Disable **Default objAir is READY**; enable **Use in-story objAir readiness**.
- Use Name / `objSlug` as the Story Clips value.
- Define MOS channels **A**, **B**, **C**, **D** in System Setup.
- In **Status -> Accepts on-air status for**, enable **Element**, corresponding
  to the controller's `roElementStat element="ITEM"` messages. Subelement is not
  required for this workflow.
- Enable **Accept status for slugs in not-ready rundowns** for DEV test rundowns
  that are not marked ready to air. Otherwise Octopus may ACK a received status
  without retaining it. The user confirmed this setting restored DEV's live MOS
  column statuses on 2026-11-30.
- Set the Meaning of **NOT READY**, **READY**, **CUE**, **PLAY**, **STOP** to **None**.
  PLAY must not mean On air: that meaning can gray earlier stories or advance
  Octopus presentation. Status colors remain an operator choice.

Ready requires an online clip and positive actual duration from current complete
Tria inventory. An arbitrary planned duration in Octopus does not make missing
media ready. The controller keeps readiness internally; its 2.x-style Cue/Play
column shows only the current CUED/PLAYING state. Status is sent only for ITEMs, and only
after an active rundown supplies the relevant identities.

In the Octopus **MOS objects -> Story clips** settings, select **Status: Without
device** (or include the device name if preferred). For the rundown **Content**
form, the per-item transport component is **Statuses (`obj.statusIds`)** in
`StoryContentMosObject`; **Status (`obj.clipStatus`)** uses a different property.
**Ready (`obj.objAirReady`)** remains media readiness and need not change during
playback. This distinction was verified against the installed Octopus 12.5.21
client's Content-field lookup. The shared production form is not changed by the
4.1.2 controller update.

The controller's 4.1.2 fix prevents its own immediate status callbacks from
overwriting a first CUE with READY. Two OK acknowledgements with different message
IDs may correspond to two different statuses; compare their payloads before
treating them as duplicate ACKs.

From 4.1.4, both the MOS Disconnect toggle and confirmed normal app close send
ITEM **NOT READY** for the configured device's uses in active cached rundowns,
plus `mosObj objAir=NOTREADY` for all non-deleted catalog objects. This clears
Octopus's separate `Ready (obj.objAirReady)` badge as well as its MOS transport
status. Durations, IDs and preferences are retained. Both ports share a total
two-second acknowledgement deadline. A temporary **Updating Octopus Objects
before MOS disconnect. Please wait** notice (or **before shutdown** on close)
closes automatically when the updates finish. MOS Disconnect leaves Tria playback
running. Reconnect republishes the catalog and restores READY only after complete
inventory with a positive actual duration is available; cue/play do not change
that READY flag. No Octopus form or device setting is modified automatically.
Final delivery cannot be guaranteed on a crash, forced termination or unavailable
connection.

Assign channels in the controller. Octopus assignments and legacy col17/col18
values have no authority. Repeating an assigned A-D keyboard shortcut clears local state
and sends an empty item channel. The tested Octopus build ACKs this without
clearing its displayed channel label; this remains a server-display limitation.

## Delete and diagnostics

From 4.5.5, if the local object catalog is missing entries, reconnect and receive
or republish/reload the relevant rundowns. Fresh full rundowns and accepted story
updates recover missing DEV references with their original object IDs; existing
records and known deletions remain unchanged. Readiness still requires current
Tria inventory and actual duration. No API account/license or new setting is
needed. Unused Media objects absent from received rundowns cannot be restored this
way, and no unused records are automatically removed. Keep full-profile backups;
see [recovery details](mos-object-message-flow.md#recovery-from-published-rundowns).

Use Media -> Action -> **Delete**, the device-aware action. The controller ACKs,
publishes `mosObj DELETED`, and compacts the full record after acknowledgement.
**Delete in Octopus only** removes no controller record and Content Sync may
restore it. Removing a story reference does not delete the reusable Media object.

For a spinning creation dialog, set Application Off / AMP Off / MOS Debug in
Settings and inspect both media directions. Expect `mosObjCreate`, `mosAck`,
`mosObj NEW`, then Octopus's acknowledgement. Distinguish no inbound request from
an accepted request waiting for object publication. Heartbeat replies must remain
enabled. Raw debug logs contain XML and should stay local.

The 4.1.0 live DEV metadata check on 2026-11-30 passed create, duplicate rejection,
same-ID update and device-aware delete. Its temporary object was cleaned up;
existing objects and production playback were untouched. Content Sync, recovery
and ITEM behavior are covered offline. See [message flow](mos-object-message-flow.md)
for runtime and persistence details.
