import { LoopButton } from "./LoopButton.js";
import { RefreshCcw } from "lucide-react";
import { memo } from "react";
import type { ReactElement } from "react";
import type { AppSnapshot, NewsroomRundownItem } from "../../shared/types.js";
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
              {snapshot.newsroom.items.length === 0 ? (
                <tr className="newsroom-table-empty">
                  <td colSpan={6}>{snapshot.mos.loadingRundownId ? "Loading Octopus rundown" : "No stories loaded"}</td>
                </tr>
              ) : (
                snapshot.newsroom.items.map((item) => (
                  <NewsroomRow key={item.storyID} item={item} selected={snapshot.newsroom.selectedStoryId === item.storyID} />
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    );
  },
  (a, b) =>
    a.snapshot.newsroom === b.snapshot.newsroom &&
    a.snapshot.mos.selectedRundownSlug === b.snapshot.mos.selectedRundownSlug &&
    a.snapshot.mos.selectedRundownId === b.snapshot.mos.selectedRundownId &&
    a.snapshot.mos.loadingRundownId === b.snapshot.mos.loadingRundownId
);

export const NewsroomRow = memo(function NewsroomRow({ item, selected }: { item: NewsroomRundownItem; selected: boolean }): ReactElement {
  return (
    <tr
      data-item-id={item.storyID}
      className={classNames(item.skipped && "skipped", selected && "selected")}
      onClick={() => void window.tria.selectNewsroomStory(item.storyID)}
    >
      <td>{item.item || "-"}</td>
      <td className="clip-cell" title={item.storySlug}>
        {item.storySlug || "-"}
      </td>
      <td className={classNames("clip-cell", item.online ? "online" : "offline")} title={item.storySlug || item.clipName}>
        {item.clipName || "-"}
      </td>
      <td>
        <LoopButton
          key={JSON.stringify([item.assignedChannel, item.commandId])}
          preference={item.loop}
          feedback={item.loopFeedback}
          label={item.clipName}
          onChange={(enabled) => void window.tria.setNewsroomStoryLoop(item.storyID, enabled)}
        />
      </td>
      <td>{item.state === "idle" ? null : <span className={classNames("state-pill", item.state)}>{item.state.toUpperCase()}</span>}</td>
      <td>
        {item.channelSynced ? (
          <span className="channel-chip" title={item.assignedChannel ? `Channel ${item.assignedChannel}` : "No channel"}>
            {item.assignedChannel ?? "-"}
          </span>
        ) : (
          <button
            className={classNames("channel-chip channel-sync-button unsynced", item.channelSyncState)}
            disabled={!item.operatorChannel || item.state !== "idle" || item.channelSyncState === "syncing"}
            title={
              item.state !== "idle"
                ? "Channel sync blocked while clip is cued/playing"
                : item.channelSyncState === "syncing"
                  ? "Syncing channel to Octopus"
                  : item.pendingNewsroomChannel
                    ? `Using ${item.assignedChannel ?? "-"}, Octopus pending ${item.pendingNewsroomChannel}`
                    : item.operatorChannel
                      ? `Click to restore Octopus channel ${item.newsroomChannel ?? "-"}`
                      : `Octopus channel ${item.newsroomChannel ?? "-"}`
            }
            onClick={(event) => {
              event.stopPropagation();
              void window.tria.syncNewsroomStoryChannel(item.storyID);
            }}
          >
            {item.assignedChannel ?? "-"}
          </button>
        )}
      </td>
    </tr>
  );
});
