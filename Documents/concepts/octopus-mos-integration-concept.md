# Octopus MOS Integration Concept

## Goal

Integrate the Electron TRIA AMP Controller with Octopus NRCS over MOS 2.8.5 so operators can work from Octopus-published rundowns while keeping the existing manual rundown workflow intact.

## Default MOS Settings

- Local host: `192.168.10.154`
- Octopus IP: `192.168.10.13`
- MOS ID: `ABSMOS`
- NCS ID: `OCTOPUS`
- Lower/media port: `10640`
- Upper/rundown port: `10641`
- Encoding/framing: UTF-8 XML messages framed by `</mos>`

## Target Workflow

1. Octopus publishes monitored rundowns through MOS.
2. The app connects to Octopus and requests available rundowns with `roReqAll`.
3. Octopus responds with `roListAll`; the app displays available rundowns in Newsroom mode.
4. The operator selects a rundown; the app requests it with `roReq`.
5. The app caches each Octopus rundown separately from the manual playlist and applies full `roReplace` snapshots plus direct `roStorySend` updates.
6. The Newsroom rundown view is read-only for ordering and reflects live Octopus renumber and story updates without requiring a manual reload.
7. If Octopus deactivates a monitored rundown, the app keeps it visible as offline until the operator removes it or Octopus reactivates it; selecting that offline rundown restores the last cached story list locally.
8. The app normalizes Octopus story metadata columns; `cols.col17` is the current VTR channel mapper.
9. The app uses `cols.col18` as the story clip name, compares that clip name with TRIA inventory, and marks rows red/green.
10. The app uses the A/B/C/D value from `cols.col17` to auto-assign rows to TRIA channels A/B/C/D.
11. Operators can override Newsroom loop/channel state; those preferences are stored per rundown and story across lineup switches and app restarts while Octopus remains the source of truth for ordering and story lifecycle.
12. Idle unsynced channel overrides can be restored to the latest Octopus mapping; cued/playing rows are protected.
13. Newsroom channel authority is split into the latest valid Octopus `newsroomChannel`, the persisted `operatorChannel`, and a derived playback assignment. Operator overrides keep priority until the operator restores the latest Octopus mapping.
14. Stories whose slug ends with `[SKIP]` are marked skipped. They are hidden by default or shown as gray, operable rows through the Newsroom setting.
15. Electron enforces a single running application instance per PC, preventing duplicate AMP, tally, and MOS connections. A second launch restores and focuses the existing window.
16. Later milestones send clip readiness/status feedback back to Octopus.

## Expected Octopus Data

Known fields from current parsing and reference material:

- `roListAll.ro[]`
  - `roID`
  - `roSlug`
  - optional timing or metadata fields
- `roList.story[]`
  - `storyID`
  - `storySlug`
  - `storyNum`
  - optional `item[]`
  - optional `mosExternalMetadata.mosPayload.octext_payloadStoryExtra.cols`

Live Octopus logs confirm `cols.col17` as the story VTR channel mapper (`A`, `B`, `C`, `D`). Values outside `A-D` are ignored. Production configuration uses `cols.col18` as the VTR ID / clip-name field; this value is compared with TRIA inventory without requiring a file extension. Comparison ignores leading and trailing spaces, but AMP commands use the exact ID returned by TRIA so boundary spaces remain part of the wire identifier.

## Event Handling Targets

The app should ACK and safely log every MOS rundown message before applying state changes.

Events to support:

- `roCreate`
- `roDelete`
- `roMetadataReplace`
- `roReadyToAir`
- `roStorySend`
- `roStoryReplace`
- `roStoryMove`
- `roStoryInsert`
- `roStoryDelete`
- `roStoryAppend`
- `roElementAction`

Known `roElementAction` operations:

- `INSERT`
- `REPLACE`
- `MOVE`
- `DELETE`
- `SWAP`

Unknown messages should use a safe fallback:

1. Parse and log raw XML plus parsed payload.
2. Find `roID` if present.
3. Send `roAck` when required.
4. Preserve the payload for later protocol analysis.

## Status Feedback Research

Possible paths for Octopus readiness feedback:

- `roElementStat` with element status such as READY, UNKNOWN, PLAY, or STOP.
- `mosItemReplace` with `objAir READY`.
- Octopus device options including `allowMosItemReplace`, `defaultObjAir`, and story clip-ready display behavior.

The preferred path should be validated against Octopus behavior before implementing production feedback.

## Milestones

### 1. MOS Infrastructure

- Isolated MOS modules under `src/main/mos`.
- Socket listeners and outbound clients.
- XML framing and parsing.
- Heartbeat response.
- `reqMachInfo` response.
- ACK any incoming rundown message containing `roID`.
- Advanced MOS console for raw RX/TX inspection.

### 2. Newsroom Discovery

- Header switch between Manual and Newsroom modes.
- `roReqAll` on MOS connection.
- Display `roListAll` rundowns.
- Load selected rundown with `roReq`.
- Render story names from `roList.story[]`.

### 3. VTR Field Discovery

- Inspect raw story payloads.
- Identify VTR_ID column key: `cols.col18`.
- Identify ABCD column key: `cols.col17`.
- Normalize Octopus story fields into a stable internal shape.

### 4. TRIA Comparison

- Compare VTR_ID values against current TRIA inventory.
- Mark available clips green and missing clips red.
- Keep Newsroom ordering read-only.

### 5. Channel Assignment

- Map ABCD field values to TRIA channels A/B/C/D.
- Prevent unsafe auto-assignment when a clip is missing.

### 6. Octopus Feedback

- Confirm the best MOS feedback command.
- Send ready/missing/playback status back to Octopus.
- Validate the visible Octopus newsroom result.

## Design Constraints

- Keep MOS code isolated from existing AMP/TRIA playback logic.
- Keep modules small and named by responsibility.
- Renderer code must use preload IPC; it must not open sockets directly.
- Preserve manual rundown behavior.
- Keep all raw protocol logging bounded in memory.
