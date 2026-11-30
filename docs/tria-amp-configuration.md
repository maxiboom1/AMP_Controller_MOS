# Tria AMP configuration and inventory diagnosis

## Server configuration reference

In Tria **Engineering Setup / Tria Config -> RS422**, select the room assigned to the channels being controlled. A-D can all use Room 1 when Room 1 has the intended AMP configuration. The controller connects to `Vtr1` through `Vtr4` on TCP `3811`, corresponding to channels A-D.

The following is Ross's documented AMP integration reference, rather than a claim that every option was enabled on this installation previously:

| Setting                                                  | Reference value / purpose                                                                                                                                                                                                       |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RS422 Protocol                                           | **AMP over Ethernet**                                                                                                                                                                                                           |
| Channel room assignments                                 | Assign A-D to the configured AMP room                                                                                                                                                                                           |
| Response Time                                            | **Fast** for operator/switcher control; **Accurate** waits for a clip to load before executing Play and is Ross's automation recommendation                                                                                     |
| Timecode Alignment / Source Alignment / Out Point Offset | Leave at `0` unless the installation requires edit offsets                                                                                                                                                                      |
| Video Edit Effect                                        | **Edit Video Track** for video-only edit operations; not an inventory switch                                                                                                                                                    |
| Disable field timecode reporting                         | **Selected** in Ross's switcher integration reference; reports once per video frame rather than per field                                                                                                                       |
| Allow overlapped commands                                | **Selected** in Ross's switcher integration reference; permits overlapping commands                                                                                                                                             |
| Allow playlist control                                   | **Selected** in Ross's switcher integration reference; permits native Tria playlists to be cued/played as clips. This does not enable AMP Controller's local rundown and is not documented as a prerequisite for clip inventory |
| Folder format                                            | **Ross** for standard/non-Sony AMP clients. Sony is a compatibility mode for Sony switchers' different folder-list implementation                                                                                               |
| Protocol ID                                              | **Generic DDR**                                                                                                                                                                                                                 |
| AMP TCP port                                             | `3811`; the RossTalk `7788` field is a separate protocol                                                                                                                                                                        |

Sources:

- [Ross: Configure a Room for AMP](https://help.rossvideo.com/tria/Tasks/Setup/Server/RS422-AMP.html).
- [Ross switcher integration reference](https://help.rossvideo.com/carbonite-device-db/Topics/Devices/Video-Server/Ross-Tria.html), including the three selected AMP checkboxes and Generic DDR.
- [Tria/Tria+ v9.3.5 release notes](https://documentation.rossvideo.com/files/Manuals/Video%20Servers/Tria/TRIA%20%26%20TRIA%2B%20Release%20Notes%20v9.3.5.pdf), section **AMP Protocol Folder Setting for Sony Switcher Control**.
- Local vendor manual: `Documents/Ross tria/Tria-Manual(4602DR-120).pdf`, pages 82-84. This older v9.0 manual predates the Folder format compatibility option.

Ross documents applying room/protocol changes through a Tria restart. Do not restart a production server merely to investigate missing inventory; schedule actual server configuration changes separately.

## Controller settings and version differences

- Use the actual target Tria IP. The 2026-11-30 DEV investigation targeted `192.168.10.43`; the repository's default remains `192.168.10.42`.
- AMP uses TCP `3811`. Inventory refresh in 3.0.6 requires channel A to be connected.
- Set Working folder to the actual media folder, such as `TEST` on the investigated server. The repository default is `IMPORTS` and does not automatically identify the server's populated folder.
- Set Frame rate to the actual server output rate for correct duration/timecode calculations; the screenshot's RS422 tab does not establish that rate.
- Current **3.0.6** uses AMP folder/ID enumeration for inventory. It has no `src/main/opengear/` integration.
- The earlier **2.1.3** implementation used openGear TCP `5254` and the `explorer.raw_clip_list` property for inventory, with AMP fallback. Moving to the 3.x branch did not carry that implementation forward. This is a source/history finding, not a reason to run an older executable on production.

## Verified investigation on 2026-11-30

The supplied screenshot showed AMP over Ethernet, A-D assigned to Room 1, Fast response, zero offsets, Edit Video Track, Ross folder format, and Generic DDR. All three AMP checkboxes were unchecked, differing from Ross's switcher integration reference. Those options were not changed during diagnosis; their unchecked state alone does not establish the cause of an empty clip list.

Saved controller settings targeted `192.168.10.43:3811`, Working folder `TEST`. Application logs showed four connected AMP channels and repeated zero-clip results.

Bounded metadata checks against that server established:

1. AMP replied to folder enumeration and returned `*EMPTY FOLDER*` for the first clip ID.
2. Explicitly selecting `TEST` was ACKed, but both immediate and delayed ID requests still returned `*EMPTY FOLDER*`. Testing `V:/TEST` also returned the marker; the working folder was restored to `TEST` afterward.
3. A read-only openGear handshake on TCP `5254` returned a complete `explorer.raw_clip_list` with **48 clips, all under `TEST`**.

Thus the server library was populated and openGear was reachable. The discrepancy was in the AMP inventory path used by the current branch; neither an empty library nor blocked openGear connectivity explained the missing inventory. The exact reason AMP returned the empty marker was not established. Reintegrating the validated openGear inventory implementation into the 3.x MOS workflow is application work, not an RS422 checkbox change.

Private raw evidence is retained under `.tools/octopus-device-setup/`; clip paths and runtime configuration are not published. No cue/play/eject, Tria configuration change, or service restart was performed for these checks.
