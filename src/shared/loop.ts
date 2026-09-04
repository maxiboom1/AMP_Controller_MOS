import type { LoopFeedback } from "./types.js";

export function effectiveLoop(preference: boolean, feedback?: LoopFeedback): boolean {
  return feedback ? feedback.repeatMode !== null && feedback.repeatMode > 0 : preference;
}

export function nextLoop(preference: boolean, feedback?: LoopFeedback): boolean {
  return !(feedback?.loopTarget ?? effectiveLoop(preference, feedback));
}

export function loopTitle(preference: boolean, feedback?: LoopFeedback): string {
  if (!feedback) return `Loop ${preference ? "on" : "off"} for next cue`;
  const mode = feedback.repeatMode === null ? "Unknown" : ["Off", "Loop", "Loop To", "Ping-Pong", "Ping-Pong To"][feedback.repeatMode];
  return `Repeat: ${mode} (${feedback.loopSource})${feedback.loopPending ? `; ${feedback.loopTarget ? "enabling" : "disabling"} loop, awaiting confirmation` : ""}`;
}
