import { RotateCw } from "lucide-react";
import type { ReactElement } from "react";
import type { LoopFeedback } from "../../shared/types.js";
import { effectiveLoop, loopTitle, nextLoop } from "../../shared/loop.js";
import { classNames } from "../utils.js";
import { useLoopDisplay } from "../hooks/useLoopDisplay.js";

export function LoopButton({
  preference,
  feedback,
  onChange,
  label,
  player = false
}: {
  preference: boolean;
  feedback?: LoopFeedback;
  onChange: (enabled: boolean) => void;
  label: string;
  player?: boolean;
}): ReactElement {
  const display = useLoopDisplay(preference, feedback, !player);
  return (
    <button
      type="button"
      className={classNames(
        player ? "icon-button" : "loop-indicator",
        "loop-toggle",
        effectiveLoop(preference, display) && "active",
        feedback?.loopPending && "pending",
        display?.repeatMode === null && "unknown"
      )}
      title={loopTitle(preference, display)}
      aria-label={`Loop ${label}`}
      aria-pressed={effectiveLoop(preference, display)}
      aria-busy={feedback?.loopPending || undefined}
      onKeyDown={(event) => {
        if (event.code === "Space" || event.code === "Enter") event.stopPropagation();
      }}
      onClick={(event) => {
        event.stopPropagation();
        onChange(nextLoop(preference, feedback));
      }}
    >
      <RotateCw size={player ? 17 : 14} />
    </button>
  );
}
