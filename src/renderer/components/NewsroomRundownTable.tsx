import { RefreshCcw } from "lucide-react";
import { memo } from "react";
import type { ReactElement } from "react";
import type { AppSnapshot, NewsroomRundownItem } from "../../shared/types.js";
import { LoopButton } from "./LoopButton.js";
import { classNames } from "../utils.js";

export const NewsroomRundownTable = memo(
  function NewsroomRundownTable({ snapshot }: { snapshot: AppSnapshot }): ReactElement {
    const title = snapshot.mos.selectedRundownSlug || snapshot.mos.selectedRundownId || "Select an Octopus rundown";
    return (
      <section className="list-column" aria-label="Octopus rundown stories">
        <div className="section-title">
          <span>{title}</span>
          <button className="icon-button" title="Refresh Tria inventory" onClick={() => void window.tria.refreshInventory()}>
            <RefreshCcw size={16} />
          </button>
        </div>
        <div className="newsroom-table-wrap">
          <table className="newsroom-table">
            <thead>
              <tr>
                <th>Item</th>
                <th>Story</th>
                <th>Clip name</th>
                <th>Loop</th>
                <th>Cue/Play</th>
                <th>Ch</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.newsroom.items.length ? (
                snapshot.newsroom.items.map((item) => (
                  <NewsroomRow key={item.runtimeID} item={item} selected={snapshot.newsroom.selectedStoryId === item.runtimeID} />
                ))
              ) : (
                <tr className="newsroom-table-empty">
                  <td colSpan={6}>{snapshot.mos.loadingRundownId ? "Loading Octopus rundown" : "No MOS object items loaded"}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    );
  },
  (a, b) =>
    a.snapshot.newsroom === b.snapshot.newsroom &&
    a.snapshot.mos.selectedRundownId === b.snapshot.mos.selectedRundownId &&
    a.snapshot.mos.selectedRundownSlug === b.snapshot.mos.selectedRundownSlug &&
    a.snapshot.mos.loadingRundownId === b.snapshot.mos.loadingRundownId
);

export const NewsroomRow = memo(function NewsroomRow({ item, selected }: { item: NewsroomRundownItem; selected: boolean }): ReactElement {
  const target = { runtimeID: item.runtimeID, storyID: item.storyID, itemID: item.itemID, objID: item.objID };
  return (
    <tr
      data-item-id={item.runtimeID}
      className={classNames(item.skipped && "skipped", selected && "selected")}
      onClick={() => void window.tria.selectNewsroomStory(target)}
    >
      <td>{item.item || "-"}</td>
      <td className="clip-cell" title={item.validationWarning ? `${item.storySlug}\n${item.validationWarning}` : item.storySlug}>
        {item.storySlug || "-"}
      </td>
      <td className={classNames("clip-cell", item.online ? "online" : "offline")} title={item.clipName}>
        {item.clipName || "-"}
      </td>
      <td>
        <LoopButton
          key={JSON.stringify([item.assignedChannel, item.commandId])}
          label={item.clipName}
          preference={item.loop}
          feedback={item.loopFeedback}
          onChange={(enabled) => void window.tria.setNewsroomStoryLoop(target, enabled)}
        />
      </td>
      <td>{item.state === "idle" ? null : <span className={classNames("state-pill", item.state)}>{item.state.toUpperCase()}</span>}</td>
      <td>
        <span className="channel-chip" title={item.assignedChannel ? `Channel ${item.assignedChannel}` : "No channel"}>
          {item.assignedChannel ?? "-"}
        </span>
      </td>
    </tr>
  );
});
