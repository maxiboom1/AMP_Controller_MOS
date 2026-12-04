import { CHANNELS, isChannelId } from "./channels.js";
import type { AutoAssignRequest, ChannelId, CuePlayState, OperatorSettings, ShortcutSettings } from "./types.js";

export const DEFAULT_OPERATOR: OperatorSettings = {
  autoCueOnEnd: false,
  autoCueDelaySeconds: 2,
  colorPlayingItems: false,
  playingItemColor: "#1d3a37"
};
export function operatorSettings(value: unknown): OperatorSettings {
  const input = (value && typeof value === "object" ? value : {}) as Partial<OperatorSettings>;
  return {
    autoCueOnEnd: input.autoCueOnEnd === true,
    autoCueDelaySeconds:
      typeof input.autoCueDelaySeconds === "number" && Number.isFinite(input.autoCueDelaySeconds)
        ? Math.max(0, Math.min(120, input.autoCueDelaySeconds))
        : 2,
    colorPlayingItems: input.colorPlayingItems === true,
    playingItemColor:
      typeof input.playingItemColor === "string" && /^#[\da-f]{6}$/i.test(input.playingItemColor)
        ? input.playingItemColor
        : DEFAULT_OPERATOR.playingItemColor
  };
}
export function shortcutSettings(input: Partial<ShortcutSettings>, defaults: ShortcutSettings): ShortcutSettings {
  const result = { ...defaults };
  const used = new Set<string>();
  for (const key of Object.keys(defaults) as (keyof ShortcutSettings)[]) {
    const entered = typeof input[key] === "string" ? input[key].trim() : defaults[key];
    const value = key.startsWith("channelPlay") || key === "autoOff" ? entered : entered || defaults[key];
    // Existing custom bindings win over newly introduced defaults.
    const conflicts = input[key] === undefined && Object.values(input).includes(value);
    result[key] = used.has(value) || conflicts ? "" : value;
    if (result[key]) used.add(result[key]);
  }
  return result;
}
export interface AssignmentRow {
  id: string;
  clipName: string;
  assignedChannel: ChannelId | null;
  state: CuePlayState;
  skipped?: boolean;
}
export function assignmentToken(rows: AssignmentRow[]): string {
  return JSON.stringify(rows.map((r) => [r.id, r.clipName, r.assignedChannel, r.state, !!r.skipped]));
}
export function planAssignments(rows: AssignmentRow[], request: AutoAssignRequest): Map<string, ChannelId> {
  if ([request.fillEmptyOnly, request.skipCued, request.skipPlaying].some((value) => typeof value !== "boolean"))
    throw new Error("Invalid assignment options");
  if (!Array.isArray(request.channels) || request.channels.some((c) => !isChannelId(c))) throw new Error("Invalid channel pool");
  const pool = CHANNELS.filter((c) => request.channels.includes(c));
  if (!pool.length) throw new Error("Select at least one channel");
  if (typeof request.excludeText !== "string" || request.excludeText.length > 1000) throw new Error("Invalid exclusion text");
  const excluded = request.excludeText.toLocaleLowerCase();
  const changes = new Map<string, ChannelId>();
  if (request.startFromSelected !== undefined && typeof request.startFromSelected !== "boolean")
    throw new Error("Invalid start selection option");
  const start = request.startFromSelected ? rows.findIndex((row) => row.id === request.selectedItemId) : 0;
  if (start < 0) throw new Error("Select a line before assigning channels");
  let index = 0;
  for (const row of rows.slice(start)) {
    if (
      (request.fillEmptyOnly && row.assignedChannel) ||
      (request.skipCued && row.state === "cued") ||
      (request.skipPlaying && row.state === "playing") ||
      (excluded && row.clipName.toLocaleLowerCase().includes(excluded))
    )
      continue;
    const channel = pool[index++ % pool.length];
    if (channel !== row.assignedChannel) changes.set(row.id, channel);
  }
  return changes;
}
