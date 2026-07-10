# Prompt 001: MOS ACK Infrastructure

Implement the first Octopus MOS integration milestone for the Electron TRIA AMP Controller.

## Scope

Build isolated MOS communication infrastructure only. Do not load, cache, filter, or render Octopus rundowns in this milestone.

## Version

Use the repository versioning rule for implementation prompts unless the user explicitly says not to bump the version.

## Settings

Add MOS settings to app settings, defaults, validation, storage merge, preload API, and the Newsroom settings UI:

- `enabled`
- `mosID`
- `ncsID`
- `octopusIp`
- `localHost`
- `mediaPort`
- `rundownPort`
- reconnect interval
- heartbeat response behavior

Default values:

- Local host: `192.168.10.162`
- Octopus IP: `192.168.10.13`
- MOS ID: `ABSMOS`
- NCS ID: `OCTOPUS`
- Lower/media port: `10640`
- Upper/rundown port: `10641`

## Snapshot State

Add MOS status to `AppSnapshot`:

- upper listener state
- lower listener state
- upper outbound client state
- lower outbound client state
- last received message type
- last ACK
- last error

## Modules

Create focused MOS modules under `src/main/mos/`:

- `mosTypes.ts`
- `mosFraming.ts`
- `mosXml.ts`
- `mosEndpoint.ts`
- `mosRouter.ts`
- `mosService.ts`

## Socket Paths

Implement four socket paths:

- local media listener on lower port
- local rundown listener on upper port
- outbound media client to Octopus lower port
- outbound rundown client to Octopus upper port

## Protocol Behavior

- Parse complete MOS messages only after `</mos>`.
- Use UTF-8 XML.
- Preserve XML attributes as `@_operation`.
- On incoming `heartbeat`, reply with `heartbeat` on the same socket.
- On incoming `reqMachInfo`, reply with minimal `listMachInfo`.
- On any incoming message containing `roID`, send `roAck` on the same socket before future processing.
- Log raw XML, parsed object, socket direction, message type, `messageID`, and ACK result through the existing app logger.

## IPC And UI

- Add manual MOS connect/disconnect IPC.
- Add a visible MOS connect/disconnect control in the app UI.
- Add an Advanced MOS Console window or panel showing bounded raw RX/TX message exchange.

## Tests

Add focused tests for:

- MOS framing with single, split, and multiple XML messages in one TCP chunk.
- XML command builders for `heartbeat`, `listMachInfo`, and `roAck`.
- `findRoID` for direct, nested, and unknown messages.
- MOS settings sanitization/default merge.

## Manual Verification

Use Octopus device settings:

- Octopus points to local host `192.168.10.162`
- lower port `10640`
- upper port `10641`
- app connects to Octopus `192.168.10.13`

Expected result:

- socket connections appear in logs
- heartbeat RX/TX works
- incoming MOS messages are logged
- rundown messages are ACKed
- Octopus does not stall waiting for ACK
