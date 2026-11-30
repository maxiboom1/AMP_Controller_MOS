import { gunzip } from "node:zlib";
import { promisify } from "node:util";

const unzip = promisify(gunzip);
const MAX_BYTES = 32 * 1024 * 1024;
export interface OpenGearMessage {
  type: string;
  slot?: number;
  payload?: Record<string, unknown>;
  zip?: string;
}

export function encodeMessage(type: string, payload: Record<string, unknown>): Buffer {
  const body = Buffer.from(JSON.stringify({ slot: 0, type, payload }));
  return Buffer.concat([Buffer.from(`${body.length}:`), body, Buffer.from(",")]);
}

export class OpenGearFramer {
  private buffer: Buffer = Buffer.alloc(0);
  push(chunk: Buffer): Buffer[] {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const frames: Buffer[] = [];
    while (this.buffer.length) {
      const colon = this.buffer.indexOf(58);
      if (colon < 0) {
        if (this.buffer.length > 30) throw new Error("Invalid netstring header");
        break;
      }
      const header = this.buffer.subarray(0, colon).toString("ascii");
      if (!/^\d+(,\d+)?$/.test(header)) throw new Error("Invalid netstring length");
      const length = header.split(",").reduce((sum, part) => sum + Number(part), 0);
      if (!Number.isSafeInteger(length) || length > MAX_BYTES) throw new Error("OpenGear frame too large");
      const end = colon + 1 + length;
      if (this.buffer.length <= end) break;
      if (this.buffer[end] !== 44) throw new Error("Invalid netstring terminator");
      frames.push(this.buffer.subarray(0, end + 1));
      this.buffer = this.buffer.subarray(end + 1);
    }
    return frames;
  }
}

export async function decodeMessage(frame: Buffer): Promise<OpenGearMessage | null> {
  const colon = frame.indexOf(58);
  const lengths = frame.subarray(0, colon).toString("ascii").split(",").map(Number);
  if (lengths[0] === 0) return null;
  const message = JSON.parse(frame.subarray(colon + 1, colon + 1 + lengths[0]).toString("utf8")) as OpenGearMessage;
  if (lengths.length === 2) {
    const binary = frame.subarray(colon + 1 + lengths[0], frame.length - 1);
    if (message.zip !== "gzip") throw new Error("Unsupported OpenGear binary encoding");
    const payload = await unzip(binary, { maxOutputLength: MAX_BYTES });
    message.payload = JSON.parse(payload.toString("utf8")) as Record<string, unknown>;
  }
  if (!message || typeof message.type !== "string") throw new Error("Invalid OpenGear message");
  return message;
}

export function inventoryPaths(message: OpenGearMessage): string[] | "partial" | null {
  const payload = message.payload;
  if (!payload) return null;
  let parameter: Record<string, unknown> | undefined;
  if (message.type === "device") {
    const params = payload.params as Record<string, Record<string, unknown>> | undefined;
    parameter = params?.["_d_explorer.raw_clip_list"];
  } else if (message.type === "value" && typeof payload.oid === "string" && payload.oid.startsWith("explorer.raw_clip_list.")) {
    return "partial";
  } else if (message.type === "value" && payload.oid === "explorer.raw_clip_list") {
    if ((payload.element !== undefined && payload.element !== false) || payload.index !== undefined) return "partial";
    parameter = payload as Record<string, unknown>;
  }
  if (!parameter) return null;
  if (!Array.isArray(parameter.value)) throw new Error("Invalid inventory array");
  return parameter.value.map((row: unknown) => {
    if (!row || typeof row !== "object") throw new Error("Invalid inventory row");
    const record = row as Record<string, unknown>;
    const value = record.clip_path ?? (record._d_clip_path as { value?: unknown } | undefined)?.value;
    if (typeof value !== "string" || !value || value.includes("\0")) throw new Error("Invalid inventory path");
    return value;
  });
}
