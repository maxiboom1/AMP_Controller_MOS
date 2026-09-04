# Optional deferred AMP experiments

**Optional and deferred; run only when separately requested.** This document records earlier evidence and a possible future diagnostic procedure. None of the experiments below is required for release 2.1.0, and implementation of that release does not authorize running them.

## Baseline to preserve

- Tria software **9.3.3**, IP `192.168.10.42`, AMP TCP `3811`.
- Channels A–D use Vtr1–Vtr4 and share **Room 1**.
- AMP over Ethernet; **Sony** folder format; **Generic DDR** protocol identity; **Fast** response.
- Allow overlapped commands and Allow playlist control selected. The supplied screenshot leaves Disable field timecode reporting unselected. Record its actual value and keep it fixed during these experiments.
- Working folder `IMPORTS`. No other AMP controller was connected during the earlier probes.

The operator temporarily selected Ross folder format and restarted services for the earlier investigation, then planned to restore Sony. Verify Sony before any future experiment; this document is not confirmation of the current hardware setting.

## Evidence collected on 2026-09-04

With the controller disconnected, direct AMP probes performed the channel greeting, selected the working folder, checked Busy and requested IDs. Native rename and import operations did not produce useful A012 ID-change results: the observed response remained `82130000`. This establishes behavior on this installation, not that every Tria implementation lacks change notifications.

Changing Next ID's requested count from `FF` to `01`, `05` and `14` still returned one clip per response. A direct 184-clip enumeration took approximately 923 ms with 185 requests. Sony/Ross comparison did not resolve the empty change reports or one-ID responses. The original application log showed much larger scan overhead from frequent application snapshots/rendering, motivating the independent cache/IPC changes.

The openGear full handshake on TCP 5254 supplied the raw list and unsolicited inventory changes. Earlier captures recorded `test1` renamed to `test` and `test2` imported, with 184→185 clips. Complete-list reads in that probe took approximately 1.4–3.6 ms (median 2.174 ms). These figures describe those probes, not an application latency guarantee.

Earlier local captures were saved in the operator's Temp folder as `amp-delta-probe-20260904.jsonl`, `amp-batch-probe-20260904.jsonl`, `amp-enumeration-benchmark-20260904.json`, `tria-ross-probe-20260904.jsonl`, and `tria-ogp-query-probe-20260904.json`. They are diagnostic evidence, not application runtime dependencies.

## Optional one-variable experiments

| Experiment        | Change from baseline                                                         | Questions                                                                                       |
| ----------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Protocol identity | Generic DDR → one documented alternate identity                              | Does only identity reporting change, or do ID-change/Next ID replies change too?                |
| Response behavior | Fast → Accurate                                                              | Do Busy, load completion and reply timing change? Does inventory behavior change independently? |
| Room isolation    | Assign one test channel to a separate room with otherwise identical settings | Are folder selection and enumeration cursors isolated per session/channel/room?                 |

For each experiment, first save screenshots of all channel-room mappings and settings. Use a scheduled operator-approved test window with transport channels idle. Change only the specified variable and restart services only when the configuration requires it. Do not combine identity, response and room changes.

Capture a baseline and changed-setting trace with UTC timestamps and monotonic elapsed time for every command and every raw response, including multiple responses in one read and bytes arriving after a nominal response. Record channel/session, requested count, folder, Busy transition, number of unique names, enumeration termination code and complete scan duration.

Use a fresh AMP session: greeting → select `IMPORTS` → inspect Busy until clear → initial list → Next ID counts `01`, `05`, `14`, `FF`. Bound requests/timeouts and require a valid end marker. Establish a baseline change request, ask the operator to rename/import/delete a uniquely named disposable clip, then repeat the change/count/full-list reads. Distinguish pushes from replies; ID count cannot detect renames or a delete/add pair with unchanged count. Compare raw byte framing before concluding a response is unsupported.

For the room-isolation experiment only, compare two channel sessions while keeping their test operations sequential. Record whether selecting a folder in one session changes the other session's folder/cursor. Any transport testing is a separate explicit operator action; do not cue or eject production clips as part of inventory diagnostics.

After each experiment, restore **Sony / shared Room 1 / Generic DDR / Fast** and all recorded checkboxes/mappings, restart if needed, reconnect, and verify all four channel assignments and the expected working folder. Stop after the agreed experiment; do not keep trying arbitrary protocol bytes.

## Documentation and interpretation

Ross documents a room as a communication configuration assignable to multiple channels and uses Fast / Generic DDR in its switcher setup example. Shared Room 1 is therefore not, by itself, evidence of an error. [Ross video server integration](https://help.rossvideo.com/carbonite-device-db/Topics/Devices/Video-Server/Ross-Tria.html).

Fast and Accurate concern play execution after loading; Accurate waits for load confirmation. This is not a documented promise that Accurate fixes inventory changes. The same page explains the optional field-timecode checkbox. [Tria AMP room configuration](https://help.rossvideo.com/tria/Tasks/Setup/Server/RS422-AMP.html).

The Sony folder-format compatibility option appears in the version 9.3.0 history. [Tria release notes through 9.3.5](https://documentation.rossvideo.com/files/Manuals/Video%20Servers/Tria/TRIA%20%26%20TRIA%2B%20Release%20Notes%20v9.3.5.pdf).

Supplied protocol references: `Documents/amp protocol/AMP_Spec_2.23- 2018.pdf`, `Documents/amp protocol/K2_Protocol_Developers_Guide.pdf`, and `Documents/Ross tria/Tria-Manual(4602DR-120).pdf`. Consult the applicable AMP command/response tables rather than assuming K2-specific behavior is implemented identically by Tria.
