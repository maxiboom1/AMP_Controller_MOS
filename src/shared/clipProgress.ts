import { timecodeToFrames } from "./timecode.js";

function validFrames(value: string | null | undefined, frameRate: number): number | null {
  if (!value || !/^\d{2}:\d{2}:\d{2}:\d{2}$/.test(value)) return null;
  const [, minutes, seconds, frames] = value.split(":").map(Number);
  if (minutes >= 60 || seconds >= 60 || frames >= frameRate) return null;
  return timecodeToFrames(value, frameRate);
}

/** Display-only progress in the same timebase as the existing TC fields. */
export function clipProgress(timecode: string, duration: string | null | undefined, frameRate: number): number | null {
  if (!Number.isInteger(frameRate) || frameRate <= 0 || frameRate > 100) return null;
  const elapsed = validFrames(timecode, frameRate);
  const total = validFrames(duration, frameRate);
  if (elapsed === null || total === null || total <= 0) return null;
  return Math.max(0, Math.min(100, (elapsed / total) * 100));
}
