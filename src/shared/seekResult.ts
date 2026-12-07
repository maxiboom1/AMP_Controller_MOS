import { isChannelId } from "./channels.js";
import type { SeekResult } from "./types.js";

/** IPC replies are runtime data even when the preload API is statically typed. */
export function isSeekResult(reply: unknown): reply is SeekResult {
  if (!reply || typeof reply !== "object") return false;
  const result = reply as Record<string, unknown>;
  if (result.ok === false) return typeof result.message === "string" && result.message.length > 0;
  return (
    result.ok === true &&
    isChannelId(result.channel) &&
    typeof result.loadedPath === "string" &&
    result.loadedPath.length > 0 &&
    typeof result.frame === "number" &&
    Number.isSafeInteger(result.frame) &&
    result.frame >= 0 &&
    typeof result.revision === "number" &&
    Number.isSafeInteger(result.revision) &&
    result.revision >= 0
  );
}
