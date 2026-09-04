import { useEffect, useState } from "react";
import type { LoopFeedback } from "../../shared/types.js";

const LOOP_DISPLAY_SETTLE_MS = 600;

// Display only: command routing and confirmation always use the original feedback.
export function useLoopDisplay(preference: boolean, feedback: LoopFeedback | undefined, debounce: boolean): LoopFeedback | undefined {
  const repeatMode = feedback ? feedback.repeatMode : preference ? 1 : 0;
  const loopSource = feedback?.loopSource ?? "unknown";
  const active = feedback !== undefined;
  const pending = feedback?.loopPending ?? false;
  const [settled, setSettled] = useState({ repeatMode, loopSource });

  useEffect(() => {
    if (debounce && active && pending) return;
    if (settled.repeatMode === repeatMode && settled.loopSource === loopSource) return;
    const commit = (): void => setSettled({ repeatMode, loopSource });
    if (!debounce || !active) {
      commit();
      return;
    }
    const timer = window.setTimeout(commit, LOOP_DISPLAY_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [repeatMode, loopSource, active, pending, debounce, settled.repeatMode, settled.loopSource]);

  return debounce && feedback ? { ...feedback, ...settled } : feedback;
}
