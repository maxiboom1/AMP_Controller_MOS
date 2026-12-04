import { CHANNELS } from "../../shared/channels.js";
import type { ChannelId } from "../../shared/types.js";
import type { OpenGearMessage } from "./protocol.js";

type ObjectValue = Record<string, unknown>;
/** Compare native paths/bare command IDs without trimming meaningful clip-name spaces. */
export function positionClipMatches(left: string, right: string): boolean {
  const path = (v: string) => v.replace(/\\/g, "/").replace(/^V:\//i, "").replace(/^\/+/, "").toLowerCase();
  const a = path(left),
    b = path(right);
  if (!a || !b) return false;
  return a.includes("/") && b.includes("/") ? a === b : a.split("/").at(-1) === b.split("/").at(-1);
}
const object = (v: unknown): ObjectValue | null => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as ObjectValue) : null);
export interface PositionFeedback {
  channel: ChannelId;
  clipPath?: string;
  speed?: number;
  position?: number;
  maximum?: number;
  writablePosition?: boolean;
  writableSpeed?: boolean;
}
/** Same nested table shapes as repeat feedback, including per-element descriptors. */
export function channelPositions(message: OpenGearMessage): PositionFeedback[] {
  const p = message.payload;
  if (!p) return [];
  const result: PositionFeedback[] = [];
  const add = (index: number, value: unknown) => {
    const row = object(value);
    if (!row || !Number.isInteger(index) || !CHANNELS[index]) return;
    const read = (key: string) => row[key] ?? object(row[`_d_${key}`])?.value;
    const update: PositionFeedback = { channel: CHANNELS[index] };
    if (typeof read("clip_name") === "string") update.clipPath = read("clip_name") as string;
    for (const key of ["speed", "position"] as const) {
      const v = read(key);
      if (typeof v === "number" && Number.isFinite(v)) update[key] = v;
    }
    const position = object(row._d_position),
      speed = object(row._d_speed);
    const maximum = object(position?.constraint)?.max;
    if (typeof maximum === "number" && Number.isSafeInteger(maximum)) update.maximum = maximum;
    if (typeof position?.readonly === "boolean") update.writablePosition = !position.readonly;
    if (typeof speed?.readonly === "boolean") update.writableSpeed = !speed.readonly;
    if (Object.keys(update).length > 1) result.push(update);
  };
  if (message.type === "device") {
    const rows = object(object(p.params)?.["_d_mira.channel"])?.value;
    if (Array.isArray(rows)) rows.forEach((v, i) => add(i, v));
  } else if ((message.type === "value" || message.type === "param") && p.oid === "mira.channel") {
    if (p.element === true && typeof p.index === "number") add(p.index, p.value);
    else if (Array.isArray(p.value)) p.value.forEach((v, i) => add(i, v));
  } else if ((message.type === "value" || message.type === "param") && typeof p.oid === "string") {
    const match = /^mira\.channel\.(\d+)(?:\.(clip_name|speed|position))?$/.exec(p.oid);
    if (match)
      add(
        Number(match[1]),
        match[2] ? { [message.type === "param" ? `_d_${match[2]}` : match[2]]: message.type === "param" ? p : p.value } : p.value
      );
  }
  return result;
}
