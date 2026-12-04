import { Circle, RefreshCcw } from "lucide-react";
import { memo } from "react";
import type { ReactElement } from "react";
import { isShortClip } from "../../shared/clipDuration.js";
import type { AppSnapshot, InventoryClip } from "../../shared/types.js";
import { classNames } from "../utils.js";
import { ModeSelector, type AppMode } from "./ModeSelector.js";

export const InventoryPanel = memo(
  function InventoryPanel({
    snapshot,
    title,
    addClipToPlaylist,
    mode,
    onModeChange
  }: {
    snapshot: AppSnapshot;
    title: string;
    addClipToPlaylist: (clip: InventoryClip) => void;
    mode: AppMode;
    onModeChange: (mode: AppMode) => void;
  }): ReactElement {
    return (
      <section className="inventory-column" aria-label="Inventory">
        <div className="section-title">
          <span title={title}>{title}</span>
          <div className="inventory-actions">
            <button className="icon-button" title="Refresh inventory" onClick={() => void window.tria.refreshInventory()}>
              <RefreshCcw size={16} />
            </button>
          </div>
          <ModeSelector mode={mode} onModeChange={onModeChange} />
        </div>

        <div className="inventory-body">
          <div className="clip-list">
            {snapshot.inventory.clips.map((clip) => (
              <InventoryRow
                key={clip.id}
                clip={clip}
                short={isShortClip(clip.duration, snapshot.settings.shortClipThresholdSeconds, snapshot.settings.frameRate)}
                addClipToPlaylist={addClipToPlaylist}
              />
            ))}
          </div>
        </div>
      </section>
    );
  },
  (a, b) =>
    a.snapshot.inventory === b.snapshot.inventory &&
    a.snapshot.settings === b.snapshot.settings &&
    a.title === b.title &&
    a.mode === b.mode &&
    a.onModeChange === b.onModeChange &&
    a.addClipToPlaylist === b.addClipToPlaylist
);

const InventoryRow = memo(function InventoryRow({
  clip,
  short,
  addClipToPlaylist
}: {
  clip: InventoryClip;
  short: boolean;
  addClipToPlaylist: (clip: InventoryClip) => void;
}): ReactElement {
  return (
    <div
      className={classNames("inventory-clip", short && "short-clip")}
      draggable
      onDoubleClick={() => addClipToPlaylist(clip)}
      onDragStart={(event) => {
        event.dataTransfer.setData("application/x-tria-clip", clip.id);
        event.dataTransfer.effectAllowed = "copy";
      }}
    >
      <Circle size={8} className="clip-dot" />
      <span title={clip.name}>{clip.name}</span>
    </div>
  );
});
