import type { AmpParsedMessage } from "../../shared/types.js";
export { framesToTimecode, timecodeToFrames } from "../../shared/timecode.js";

export const AMP = {
  LIST_FIRST_FOLDER: "CMDS0004A02A\n",
  LIST_NEXT_FOLDER: "CMDS0004A02B\n",
  LIST_FIRST_ID: "CMDS0008A2140000\n",
  LIST_NEXT_ID: "CMDS0006a115FF\n",
  ID_LOADED_REQUEST: "CMDS0004A016\n",
  CURRENT_TIME_TIMER: "CMDS0006610C04\n",
  STATUS_SENSE_ALL: "CMDS000661200F\n",
  PLAY: "CMDS00042001\n",
  STOP: "CMDS00042000\n",
  EJECT: "CMDS0004200F\n",
  LOOP_ON: "CMDS0006414201\n",
  LOOP_OFF: "CMDS0006414200\n",
  AUTO_MODE_ON: "CMDS00044041\n",
  SET_BIN: "a20e",
  LOAD_CLIP: "4a14",
  ID_DURATION_REQUEST: "a217",
  ACK: "1001",
  NAK: "1111",
  ERROR: "1112",
  LIST_FIRST_FOLDER_RETURN: "822a",
  LIST_NEXT_FOLDER_RETURN: "822b",
  FOLDER_LIST_COMPLETE: "802a",
  BIN_LIST_COMPLETE: "802b",
  ID_RETURN: "8a14",
  NO_MORE_ID: "8014",
  ID_INFO_RETURN: "8a13",
  ID_LOADED_RETURN: "8216",
  NO_ID_LOADED_RETURN: "8016",
  ID_DURATION_RETURN: "8417",
  ID_DURATION_NOT_FOUND_RETURN: "8017"
} as const;

const SIMPLE_CODES = new Set<string>([
  AMP.ACK,
  AMP.NAK,
  AMP.ERROR,
  AMP.FOLDER_LIST_COMPLETE,
  AMP.BIN_LIST_COMPLETE,
  AMP.NO_MORE_ID,
  AMP.NO_ID_LOADED_RETURN,
  AMP.ID_DURATION_NOT_FOUND_RETURN
]);

const VARIABLE_LENGTH_CODES = new Set<string>([
  AMP.LIST_FIRST_FOLDER_RETURN,
  AMP.LIST_NEXT_FOLDER_RETURN,
  AMP.ID_RETURN,
  AMP.ID_LOADED_RETURN
]);

export function ampGreeting(vtrNumber: number): string {
  return `CRAT0007204Vtr${vtrNumber}\n`;
}

export function buildAmpStringCommand(value: string, commandType: string): string {
  const bytes = Buffer.from(value, "utf8");
  const clipNameLen = bytes.length.toString(16).padStart(4, "0");
  const actualCountByte = (bytes.length + 2).toString(16).padStart(4, "0");
  const totalCmdCounter = (bytes.length * 2 + 12).toString(10).padStart(4, "0");
  return `CMDS${totalCmdCounter}${commandType}${actualCountByte}${clipNameLen}${bytes.toString("hex")}\n`;
}

export function buildAmpFixedCommand(commandHex: string, dataHex = ""): string {
  const payload = `${commandHex}${dataHex}`;
  return `CMDS${payload.length.toString(10).padStart(4, "0")}${payload}\n`;
}

export function normalizeClipPath(folder: string, clipNameOrPath: string): string {
  const normalizedClip = clipNameOrPath.replace(/\\/g, "/");
  if (/^V:\//i.test(normalizedClip)) {
    return `V:/${normalizedClip.replace(/^V:\//i, "").replace(/^\/+/, "")}`;
  }

  if (normalizedClip.startsWith("/")) {
    return `V:/${normalizedClip.replace(/^\/+/, "")}`;
  }

  const cleanedFolder = folder
    .replace(/\\/g, "/")
    .replace(/^V:\//i, "")
    .replace(/^\/+|\/+$/g, "");
  const cleanedClip = normalizedClip.replace(/^\/+/, "");

  if (!cleanedFolder) {
    return `V:/${cleanedClip}`;
  }

  return `V:/${cleanedFolder}/${cleanedClip}`;
}

export function isEmptyFolderMarker(name: string): boolean {
  return name.trim().toUpperCase() === "*EMPTY FOLDER*";
}

export function parseAmpMessages(buffer: string): { messages: AmpParsedMessage[]; rest: string } {
  const messages: AmpParsedMessage[] = [];
  let rest = buffer;

  while (rest.length >= 4) {
    const wireCode = rest.slice(0, 4);
    const code = wireCode.toLowerCase();

    if (SIMPLE_CODES.has(code)) {
      messages.push({
        code,
        kind: code === AMP.ACK ? "ack" : code === AMP.NAK ? "nak" : code === AMP.ERROR ? "error" : "complete",
        raw: wireCode
      });
      rest = rest.slice(4);
      continue;
    }

    if (VARIABLE_LENGTH_CODES.has(code)) {
      if (rest.length < 8) {
        break;
      }

      const lengthText = rest.slice(4, 8);
      if (!/^[0-9a-fA-F]{4}$/.test(lengthText)) {
        messages.push({
          code,
          kind: "error",
          raw: rest.slice(0, Math.min(rest.length, 16))
        });
        rest = rest.slice(4);
        continue;
      }

      const payloadLength = Number.parseInt(lengthText, 16) * 2;
      const fullLength = 8 + payloadLength;
      if (rest.length < fullLength) {
        break;
      }

      const raw = rest.slice(0, fullLength);
      messages.push({
        code,
        kind: "payload",
        length: Number.parseInt(lengthText, 16),
        payloadHex: rest.slice(8, fullLength),
        raw
      });
      rest = rest.slice(fullLength);
      continue;
    }

    const fixedByteCount = Number.parseInt(wireCode[1], 16);
    if (!Number.isFinite(fixedByteCount)) {
      messages.push({
        code,
        kind: "error",
        raw: rest.slice(0, Math.min(rest.length, 16))
      });
      rest = rest.slice(4);
      continue;
    }

    const payloadLength = fixedByteCount * 2;
    const fullLength = 4 + payloadLength;
    if (rest.length < fullLength) {
      break;
    }

    const raw = rest.slice(0, fullLength);
    messages.push({
      code,
      kind: "payload",
      length: fixedByteCount,
      payloadHex: rest.slice(4, fullLength),
      raw
    });
    rest = rest.slice(fullLength);
  }

  return { messages, rest };
}

export interface AmpTransportStatus {
  busy: boolean;
  stop: boolean;
  play: boolean;
  record: boolean;
  still: boolean;
  cueComplete: boolean;
  inPreset: boolean;
  autoMode: boolean;
  loop: boolean;
}

export function parseStatusSense(payloadHex: string): AmpTransportStatus | null {
  if (!/^(?:[0-9a-f]{2}){5,}$/i.test(payloadHex)) return null;
  const bytes = payloadHex.match(/.{1,2}/g)?.map((value) => Number.parseInt(value, 16));
  if (!bytes || bytes.length < 5) {
    return null;
  }

  return {
    busy: (bytes[0] & 0x80) !== 0,
    stop: (bytes[1] & 0x20) !== 0,
    play: (bytes[1] & 0x01) !== 0,
    record: (bytes[1] & 0x02) !== 0,
    still: (bytes[2] & 0x02) !== 0,
    cueComplete: (bytes[2] & 0x01) !== 0,
    inPreset: (bytes[3] & 0x01) !== 0,
    autoMode: (bytes[3] & 0x80) !== 0,
    loop: (bytes[4] & 0x20) !== 0
  };
}

export function parseTimecodeHex(payloadHex: string): string | null {
  const bytes = payloadHex.match(/.{1,2}/g);
  if (!bytes || bytes.length < 4) {
    return null;
  }

  const [frames, seconds, minutes, hours] = bytes;
  return `${hours}:${minutes}:${seconds}:${frames}`.toUpperCase();
}

export function decodeAmpNameList(payloadHex: string, strict = false): string[] {
  if (strict && !/^(?:[0-9a-fA-F]{2})+$/.test(payloadHex)) throw new Error("Malformed AMP name bytes");
  const names: string[] = [];
  let cursor = 0;

  while (cursor + 4 <= payloadHex.length) {
    const byteLength = Number.parseInt(payloadHex.slice(cursor, cursor + 4), 16);
    cursor += 4;

    if (!Number.isFinite(byteLength) || byteLength < 0) {
      if (strict) throw new Error("Invalid AMP name length");
      break;
    }

    const hexLength = byteLength * 2;
    if (cursor + hexLength > payloadHex.length) {
      if (strict) throw new Error("Truncated AMP name");
      break;
    }

    const nameHex = payloadHex.slice(cursor, cursor + hexLength);
    names.push(Buffer.from(nameHex, "hex").toString("utf8"));
    cursor += hexLength;
  }

  if (strict && (cursor !== payloadHex.length || names.some((name) => !name || name.includes("\0"))))
    throw new Error("Incomplete AMP name list");

  return names;
}
