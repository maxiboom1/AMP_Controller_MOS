import type { ChannelId, RepeatMode } from "../../shared/types.js";
import { CHANNELS } from "../../shared/channels.js";
import type { OpenGearMessage } from "./protocol.js";

export interface ChannelRepeatUpdate {
  channel: ChannelId;
  repeat?: RepeatMode;
  clipPath?: string;
}
const object = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
function field(row: Record<string, unknown>, name: string): unknown {
  return row[name] ?? object(row[`_d_${name}`])?.value;
}

/** Ignore all clock/position changes before creating application state. */
export function channelRepeats(message: OpenGearMessage): ChannelRepeatUpdate[] {
  const p = message.payload;
  if (!p) return [];
  const result: ChannelRepeatUpdate[] = [];
  const add = (index: number, value: unknown): void => {
    if (!Number.isInteger(index) || index < 0 || index >= CHANNELS.length) return;
    const row = object(value);
    if (!row) return;
    const repeat = field(row, "repeat"),
      clipPath = field(row, "clip_name");
    const update: ChannelRepeatUpdate = { channel: CHANNELS[index] };
    if (typeof repeat === "number" && Number.isInteger(repeat) && repeat >= 0 && repeat <= 4) update.repeat = repeat as RepeatMode;
    if (typeof clipPath === "string") update.clipPath = clipPath;
    if (update.repeat !== undefined || update.clipPath !== undefined) result.push(update);
  };
  if (message.type === "device") {
    const param = object(object(p.params)?.["_d_mira.channel"]);
    if (Array.isArray(param?.value)) param.value.forEach((v, i) => add(i, v));
  } else if (message.type === "value" && p.oid === "mira.channel") {
    if (p.element === true && typeof p.index === "number") add(p.index, p.value);
    else if (Array.isArray(p.value) && p.index === undefined) p.value.forEach((v, i) => add(i, v));
  } else if (message.type === "value" && typeof p.oid === "string") {
    const match = /^mira\.channel\.(\d+)(?:\.(repeat|clip_name))?$/.exec(p.oid);
    if (match) add(Number(match[1]), match[2] ? { [match[2]]: p.value } : p.value);
  }
  return result;
}
