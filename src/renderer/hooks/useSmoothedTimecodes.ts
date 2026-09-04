import { useEffect, useRef, useState } from "react";
import { framesToTimecode, timecodeToFrames } from "../../shared/timecode.js";
import type { PlayerState } from "../../shared/types.js";

export interface SmoothedTimecode {
  timecode: string;
  remaining: string;
}
export function useSmoothedTimecode(player: PlayerState, frameRate: number): SmoothedTimecode {
  const [, tick] = useState(0);
  const sync = useRef({ key: "", at: performance.now(), time: null as number | null, remaining: null as number | null });
  const key = [player.loadedPath, player.connection, player.state, player.timecode, player.remaining, frameRate].join("|");
  useEffect(() => {
    sync.current = {
      key,
      at: performance.now(),
      time: timecodeToFrames(player.timecode, frameRate),
      remaining: timecodeToFrames(player.remaining, frameRate)
    };
  }, [key, player.timecode, player.remaining, frameRate]);
  useEffect(() => {
    if (!player.currentClip || player.state !== "playing" || player.connection !== "connected") return;
    const timer = window.setInterval(() => tick((value) => value + 1), Math.max(16, Math.round(1000 / frameRate)));
    return () => window.clearInterval(timer);
  }, [player.currentClip, player.state, player.connection, frameRate]);
  if (sync.current.key !== key || player.state !== "playing" || player.connection !== "connected" || sync.current.time === null)
    return { timecode: player.timecode, remaining: player.remaining };
  const elapsed = Math.floor(((performance.now() - sync.current.at) * frameRate) / 1000);
  return {
    timecode: framesToTimecode(sync.current.time + elapsed, frameRate),
    remaining: sync.current.remaining === null ? "--:--:--:--" : framesToTimecode(sync.current.remaining - elapsed, frameRate)
  };
}
