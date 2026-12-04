import { useRef, type ReactElement } from "react";
import type { TableMode } from "../../shared/uiLayout.js";
export type AppMode = TableMode;
export function ModeSelector({ mode, onModeChange }: { mode: AppMode; onModeChange: (mode: AppMode) => void }): ReactElement {
  const pointerSelection = useRef(false);
  return (
    <select
      className="mode-selector"
      aria-label="Rundown mode"
      value={mode}
      onPointerDown={() => {
        pointerSelection.current = true;
      }}
      onKeyDown={() => {
        pointerSelection.current = false;
      }}
      onChange={(event) => {
        onModeChange(event.target.value === "newsroom" ? "newsroom" : "manual");
        if (pointerSelection.current) event.currentTarget.blur();
        pointerSelection.current = false;
      }}
    >
      <option value="manual">Manual</option>
      <option value="newsroom">Newsroom</option>
    </select>
  );
}
