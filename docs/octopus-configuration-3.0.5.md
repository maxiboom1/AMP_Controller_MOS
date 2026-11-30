# Octopus configuration for AMP Controller MOS 3.0.6

## Device identity and connections

- `mosID`: `ABSMOS`
- `ncsID`: `OCTOPUS`
- Media/lower port: `10640`
- Rundown/upper port: `10641`
- Allowed object type: `VIDEO`
- Content Sync / `mosListAll`: enabled

For DEV, use `mosID=DEV`, local host `192.168.10.25`, media port `10530`, and rundown port `10531` in both applications. Keep **Send and receive messages in UTF8** enabled in Octopus. The controller must have **Reply to heartbeats** enabled. Do not change the ABSMOS production device when configuring DEV.

## Object creation

Enable **Allow MOS object create**, **Use MOS object create**, and **Default MOS object create**. Disable **Autocreate** and leave the object naming pattern empty because the operator enters an arbitrary TRIA clip ID.

The story pencil menu also requires **Script toolbar -> Config -> Advanced -> Using plugin-less MOS create**. This is separate from the MOS device's Placeholders tab. If the checkbox is disabled with a lock icon, use the **Admin** button to edit the administrator-controlled setting. This affects script menus across Octopus; existing per-device **Create** media rights still apply. Do not change user rights to solve a hidden menu when the user can already create on DEV through Media.

The [Octopus Script Config guide](octopus-portal/user/UserGuide/user-guide-scripts/index.html#advanced) describes this option for devices without an ActiveX/HTML5 plugin. The [Media Rights guide](octopus-portal/admin/AdminGuide/admin-guide-users-and-user-groups/index.html) explicitly names it as the visibility control for Create and Autocreate in scripts.

Verified native DEV menu path:

1. Edit the story VIDEO/VTR element.
2. Use pencil -> **Create on DEV**.
3. Confirm DEV is selected in the MOS object dialog.
4. Enter the exact TRIA clip ID and a duration, then press OK to create the object for the element.

On 2026-11-30 the script setting was found disabled and administrator-locked. Enabling it immediately exposed **Create on DEV** in MOS-TEST's pencil menu. Selecting the action opened the native dialog with DEV preselected; the verification dialog was canceled without creating/replacing an object. A client restart alone had not exposed the action. The DEV placeholder shortcut remains `2`; a shortcut number, naming pattern, or Autocreate setting alone does not enable the menu.

The previously verified alternate path is pencil -> **Browse** -> **Action / New** -> DEV. After creating an object in Media, select **Use** to attach it. No production MOSAgent restart is needed for the script-menu setting.

Reuse an existing object through Name search or Browse. Active normalized clip IDs are unique and a duplicate create is rejected.

## Readiness, status, and channel display

- Disable **Default objAir is READY**.
- Keep **Use in-story objAir readiness** enabled.
- Use object Name / `objSlug` as the clip identifier and Story Clips display value.
- Create MOS channels `A`, `B`, `C`, and `D` in System Setup.
- Set the Meaning of `NOT READY`, `READY`, `CUE`, `PLAY`, and `STOP` to **None**. In particular, PLAY must not mean On air. This prevents the status feedback from graying earlier stories or advancing the rundown.
- Configure colors freely; READY should normally be green and NOT READY red.

The app sends ITEM-only lifecycle feedback and owns the channel assignment. Incoming Octopus `itemChannel` values are ignored. There is no local-versus-Octopus mismatch indicator or manual sync action: Octopus reflects the controller's A-D state.

When an operator selects `-` in the controller, version 3.0.5 sends an explicit empty `<itemChannel/>` in `roElementStat`. The tested Octopus build ACKs this message but retains its last displayed channel. Omitting `itemChannel` also retains the previous value. The supported status-only clearing mechanism remains an [open question for Octopus](questions-to-octopus.md); `mosItemReplace` is intentionally not used for this transient controller state.

The Ready column is derived from object readiness and positive duration. The MOS column is derived from the item's READY/NOT READY/CUE/PLAY/STOP lifecycle. The operational rule is one ABSMOS object per story; multiple objects are still handled independently and displayed with a validation warning.

## Catalog deletion

Use Media **Delete** for the normal device-aware path. The app ACKs the request, publishes `mosObj DELETED`, and removes the full cached object after Octopus acknowledges it.

Do not use **Delete in Octopus only** for routine cleanup. That action can remove only the Octopus copy without notifying ABSMOS, allowing Content Sync to restore the cached object. Removing the object from a story also does not delete the Media object.

For this Octopus build, live acceptance must record the actual MOS traffic produced by:

- Media -> Delete
- Media -> Delete in Octopus only
- Administration -> Delete unused

## Rundown edit compatibility

Version 3.0.5 accepts both Octopus item representations used during a clip-name edit: `story.item` and `storyBody.storyItem`. A partial `roStorySend` that omits item data is merged with the cached story, so it cannot temporarily empty the object-only rundown or remove the item's channel and loop preference.

## Offline documentation

The captured portal is indexed at [octopus-portal/INDEX.md](octopus-portal/INDEX.md). Refresh and local-serving instructions are in [octopus-portal/README.md](octopus-portal/README.md).

## Focused MOS logging

In Settings -> Logging, select **Application Off**, **AMP Off**, and **MOS Debug** to capture only complete inbound and outbound MOS XML. MOS Normal keeps lifecycle messages and warnings but omits raw RX/TX payloads.

On 2026-11-30, the DEV app had heartbeat replies disabled and MOS Normal logging selected. After enabling replies and MOS Debug, a bounded `DEV-CODEX-CREATE-CHECK-1337` request completed: Octopus sent `mosObjCreate` on the media listener, AMP replied with `mosAck`, AMP published `mosObj NEW`, and Octopus ACKed that metadata on the media client. The object appeared in Media. This verifies metadata creation, not media-file creation or playback. A missing TRIA clip correctly remains NOTREADY with zero duration even if a planned duration was entered in Octopus.

The same diagnostic object was attached to the Opening Jingle story in MOS-TEST. Octopus sent `roStoryAppend` with `mosID=DEV`; 3.0.6 displayed the row and sent `roElementStat NOT READY`, which Octopus acknowledged. No cue, play, or eject command was issued.

For a spinning creation dialog, distinguish no inbound request from an ACK received while waiting for metadata. Inspect both media endpoints and check the complete ACK/object exchange. The required `mosObjCreate` response is described in the [MOS 2.8.5 specification](https://mosprotocol.com/wp-content/MOS-Protocol-Documents/MOS_Protocol_Version_2.8.5_Final.htm#mosObjCreate).
