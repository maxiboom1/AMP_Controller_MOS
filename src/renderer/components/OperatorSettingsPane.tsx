import type { ReactElement } from "react";
import type { OperatorSettings } from "../../shared/types.js";
import { operatorSettings } from "../../shared/operator.js";
export function OperatorSettingsPane({
  value,
  onChange
}: {
  value: OperatorSettings;
  onChange(value: OperatorSettings): void;
}): ReactElement {
  const settings = operatorSettings(value);
  return (
    <div className="settings-pane operator-settings">
      <label>
        <input
          type="checkbox"
          checked={settings.autoCueOnEnd}
          onChange={(e) => onChange({ ...settings, autoCueOnEnd: e.target.checked })}
        />
        Auto-cue next clip on end
      </label>
      <label>
        Delay (seconds)
        <input
          type="number"
          min={0}
          max={120}
          step={0.1}
          value={settings.autoCueDelaySeconds}
          onChange={(e) => onChange({ ...settings, autoCueDelaySeconds: Number(e.target.value) })}
        />
      </label>
      <p className="helper-text">
        Cues the next ready item assigned to the same channel in the current list. Loop and the item's Auto stop indicator prevent
        continuation.
      </p>
      <label>
        <input
          type="checkbox"
          checked={settings.colorPlayingItems}
          onChange={(e) => onChange({ ...settings, colorPlayingItems: e.target.checked })}
        />
        Color playing items
      </label>
      <label>
        Playing item color
        <input
          type="color"
          value={settings.playingItemColor}
          onChange={(e) => onChange({ ...settings, playingItemColor: e.target.value })}
        />
      </label>
    </div>
  );
}
