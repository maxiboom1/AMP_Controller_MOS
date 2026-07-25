import { RotateCw } from "lucide-react";
import type { ReactElement } from "react";
import type { AppSnapshot } from "../../shared/types.js";
import { classNames } from "../utils.js";

export function NewsroomRundownTable({ snapshot }: { snapshot: AppSnapshot }): ReactElement {
  const title = snapshot.mos.selectedRundownSlug || snapshot.mos.selectedRundownId || "Select an Octopus rundown";

  return (
    <section className="list-column" aria-label="Octopus rundown stories">
      <div className="section-title">
        <span>{title}</span>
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
                <tr
                  key={item.runtimeID}
                  data-item-id={item.runtimeID}
                  className={classNames(item.skipped && "skipped", snapshot.newsroom.selectedStoryId === item.runtimeID && "selected")}
                  onClick={() =>
                    void window.tria.selectNewsroomStory({
                      runtimeID: item.runtimeID,
                      storyID: item.storyID,
                      itemID: item.itemID,
                      objID: item.objID
                    })
                  }
                >
                  <td>{item.item || "-"}</td>
                  <td className="clip-cell" title={item.storySlug}>
                    {item.storySlug || "-"}
                  </td>
                  <td className={classNames("clip-cell", item.online ? "online" : "offline")} title={item.storySlug || item.clipName}>
                    {item.clipName || "-"}
                  </td>
                  <td>
                    <span
                      className={classNames("loop-indicator", item.loop && "active")}
                      title={item.loop ? "Loop enabled" : "Loop disabled"}
                    >
                      <RotateCw size={14} />
                    </span>
                  </td>
                  <td>
                    {item.state === "idle" ? null : (
                      <span className={classNames("state-pill", item.state)}>{item.state.toUpperCase()}</span>
                    )}
                  </td>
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
                          void window.tria.syncNewsroomStoryChannel({
                            runtimeID: item.runtimeID,
                            storyID: item.storyID,
                            itemID: item.itemID,
                            objID: item.objID
                          });
                        }}
                      >
                        {item.assignedChannel ?? "-"}
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
