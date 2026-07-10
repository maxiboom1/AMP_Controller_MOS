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
              <th>Clip name</th>
              <th>Loop</th>
              <th>Cue/Play</th>
              <th>Ch</th>
            </tr>
          </thead>
          <tbody>
            {snapshot.newsroom.items.length === 0 ? (
              <tr className="newsroom-table-empty">
                <td colSpan={5}>{snapshot.mos.loadingRundownId ? "Loading Octopus rundown" : "No stories loaded"}</td>
              </tr>
            ) : (
              snapshot.newsroom.items.map((item) => (
                <tr
                  key={item.storyID}
                  data-item-id={item.storyID}
                  className={classNames(snapshot.newsroom.selectedStoryId === item.storyID && "selected", !item.online && "offline")}
                  onClick={() => void window.tria.selectNewsroomStory(item.storyID)}
                >
                  <td>{item.item || "-"}</td>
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
                    <span
                      className={classNames("channel-chip", !item.channelSynced && "unsynced")}
                      title={
                        item.channelSynced
                          ? item.assignedChannel
                            ? `Channel ${item.assignedChannel}`
                            : "No channel"
                          : item.pendingMosVtrChannel
                            ? `Using ${item.assignedChannel ?? "-"}, Octopus pending ${item.pendingMosVtrChannel}`
                            : `Using ${item.assignedChannel ?? "-"}, Octopus ${item.mosVtrChannel ?? "-"}`
                      }
                    >
                      {item.assignedChannel ?? "-"}
                    </span>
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
