import { RefreshCcw } from "lucide-react";
import type { ReactElement } from "react";

export type AppMode = "manual" | "newsroom";

export function ChannelsHeader({ mode, onModeChange }: { mode: AppMode; onModeChange: (mode: AppMode) => void }): ReactElement {
  return (
    <div className="players-header">
      <span>Available channels</span>
      <div className="channels-header-actions">
        <select
          aria-label="Rundown mode"
          value={mode}
          onChange={(event) => onModeChange(event.target.value === "newsroom" ? "newsroom" : "manual")}
        >
          <option value="manual">Manual</option>
          <option value="newsroom">Newsroom</option>
        </select>
        {mode === "newsroom" && (
          <button className="icon-button" title="Refresh Tria inventory" onClick={() => void window.tria.refreshInventory()}>
            <RefreshCcw size={16} />
          </button>
        )}
      </div>
    </div>
  );
}
