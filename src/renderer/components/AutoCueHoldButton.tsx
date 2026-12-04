import { Square } from "lucide-react";
import type { ReactElement } from "react";
import { classNames } from "../utils.js";
export function AutoCueHoldButton({ enabled, onChange }: { enabled: boolean; onChange(enabled: boolean): void }): ReactElement {
  return (
    <button
      className={classNames("mini-icon", "auto-hold", enabled && "active")}
      aria-pressed={enabled}
      title={enabled ? "Hold after this item: automatic next cue is blocked" : "Allow automatic next cue after this item"}
      onClick={(event) => {
        event.stopPropagation();
        onChange(!enabled);
      }}
    >
      <Square size={14} />
    </button>
  );
}
