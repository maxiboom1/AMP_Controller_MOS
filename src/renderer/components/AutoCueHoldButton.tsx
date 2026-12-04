import { Square } from "lucide-react";
import type { ReactElement } from "react";
import { classNames } from "../utils.js";
export function AutoCueHoldButton({ enabled, onChange }: { enabled: boolean; onChange(enabled: boolean): void }): ReactElement {
  return (
    <button
      type="button"
      className={classNames("loop-indicator", "auto-hold", enabled && "active")}
      aria-label="Auto off"
      aria-pressed={enabled}
      title={enabled ? "Hold after this item: automatic next cue is blocked" : "Allow automatic next cue after this item"}
      onKeyDown={(event) => {
        if (event.code === "Space" || event.code === "Enter") event.stopPropagation();
      }}
      onClick={(event) => {
        event.stopPropagation();
        onChange(!enabled);
      }}
    >
      <Square size={14} />
    </button>
  );
}
