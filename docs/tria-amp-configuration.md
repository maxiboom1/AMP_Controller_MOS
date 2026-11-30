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
- AMP uses TCP `3811`. In 3.1.0 it handles transport, timecodes and duration queries; OGP inventory does not require an AMP channel. AMP fallback requires channel A.
- Set Working folder to the actual media folder, such as `TEST` on the investigated server. The repository default is `IMPORTS` and does not automatically identify the server's populated folder.
- Set Frame rate to the actual server output rate for correct duration/timecode calculations; the screenshot's RS422 tab does not establish that rate.
- **3.0.6 and earlier 3.x builds** used AMP folder/ID enumeration for inventory without openGear integration. **3.1.0** restores OGP inventory and channel-repeat feedback within the current 3.x MOS controller.
- The earlier **2.1.3** implementation used openGear TCP `5254` and the `explorer.raw_clip_list` property for inventory, with AMP fallback. Moving to the 3.x branch did not carry that implementation forward. This is a source/history finding, not a reason to run an older executable on production.

## Verified investigation on 2026-11-30

The supplied screenshot showed AMP over Ethernet, A-D assigned to Room 1, Fast response, zero offsets, Edit Video Track, Ross folder format, and Generic DDR. All three AMP checkboxes were unchecked, differing from Ross's switcher integration reference. Those options were not changed during diagnosis; their unchecked state alone does not establish the cause of an empty clip list.

Saved controller settings targeted `192.168.10.43:3811`, Working folder `TEST`. Application logs showed four connected AMP channels and repeated zero-clip results.

Bounded metadata checks against that server established:

1. AMP replied to folder enumeration and returned `*EMPTY FOLDER*` for the first clip ID.
2. Explicitly selecting `TEST` was ACKed, but both immediate and delayed ID requests still returned `*EMPTY FOLDER*`. Testing `V:/TEST` also returned the marker; the working folder was restored to `TEST` afterward.
3. A read-only openGear handshake on TCP `5254` returned a complete `explorer.raw_clip_list` with **48 clips, all under `TEST`**.

Thus the server library was populated and openGear was reachable. The discrepancy was in the AMP inventory path used by the current branch; neither an empty library nor blocked openGear connectivity explained the missing inventory. The exact reason AMP returned the empty marker was not established. Version 3.1.0 addresses this discrepancy by restoring OGP in the current MOS workflow. The server-side cause of AMP returning the empty marker remains unconfirmed.

Private raw evidence is retained under `.tools/octopus-device-setup/`; clip paths and runtime configuration are not published. No cue/play/eject, Tria configuration change, or service restart was performed for these checks.

## OGP operation in 3.1.0

Connect opens OGP on the configured Tria IP, TCP **5254**, alongside the four AMP connections on the configured AMP port. The initialization handshake requests full device detail. The complete `explorer.raw_clip_list` is validated before it becomes the catalog baseline; individual/partial changes trigger a full value request. Only the configured Working folder is displayed and supplied to MOS. Folder separators and drive prefixes are normalized while clip command IDs retain their exact spaces.

OGP verifies the full list every **30 seconds**. Initialization/full-read responses have a **5-second** deadline; a connection silent for **15 seconds** is considered lost. It retries every **5 seconds**. Fragmented and gzip frames are supported with bounded frame/decode queues. Raw wire traffic is logged only with **AMP / OGP Debug**; Normal records lifecycle events, Off suppresses this protocol domain.

If OGP initialization fails or its connection is lost, AMP inventory enumeration takes over when channel A is available. Advanced **AMP ID Change Poll ms** and **AMP Inventory ms** control only fallback polling; AMP transport polling continues during OGP operation. An incomplete AMP read times out after 15 seconds without discarding cached rows. A validated OGP baseline takes priority again immediately on recovery, and late AMP list replies are ignored.

The inventory heading shows **OGP** or **AMP** and **stale** when cached clips have not been revalidated. A timeout, malformed/partial OGP list, disconnect, or empty AMP fallback after a populated OGP baseline cannot publish a false mass deletion to MOS. An explicitly validated empty OGP list can confirm an empty folder. Cached inventory is kept in memory; settings, playlists, and the MOS catalog retain their existing persistence.

OGP `mira.channel` repeat feedback is used only when its clip path matches the AMP-loaded clip in the selected folder. OGP does not issue playback or repeat-setting commands. Cue, play, pause, eject, loop commands, durations, and timecodes remain AMP operations. Connecting no longer sends an automatic eject. Existing Octopus DEV UTF-8/device/rundown settings are unchanged.

The protocol implementation is selectively restored from the repository's 2.1.3 baseline (`969c428`), rather than reverting 3.x MOS features. Live verification is limited to metadata; no cue/play/eject or server restart is part of the validation.

A live check of the restored 3.x OGP client on 2026-11-30 returned **48 TEST clips** at initialization and again after its scheduled 30-second full request. The connection stayed ready without errors or reconnects. Controller/MOS handover, exact-ID duration requests, empty fallback protection, reconnect recovery, repeat matching, folder changes, and stale duration replies are covered by offline regression tests. This does not claim live playback acceptance.
