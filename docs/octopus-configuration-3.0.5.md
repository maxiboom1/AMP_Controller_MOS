# Octopus configuration for AMP Controller MOS 3.0.5

## Device identity and connections

- `mosID`: `ABSMOS`
- `ncsID`: `OCTOPUS`
- Media/lower port: `10640`
- Rundown/upper port: `10641`
- Allowed object type: `VIDEO`
- Content Sync / `mosListAll`: enabled

## Object creation

Enable **Allow MOS object create**, **Use MOS object create**, and **Default MOS object create**. Disable **Autocreate** and leave the object naming pattern empty because the operator enters an arbitrary TRIA clip ID.

Preferred native workflow:

1. Edit the story VIDEO/VTR element.
2. Use the pencil or Name-field suggestion menu.
3. Choose **Create on ABSMOS**.
4. Enter the exact TRIA clip ID and press OK.
5. Confirm that Octopus creates and attaches the returned object without opening Media and pressing Use.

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
