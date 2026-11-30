import { AlertTriangle } from "lucide-react";
import { memo } from "react";
import type { ReactElement } from "react";
import type { AppSnapshot, NewsroomRundownItem } from "../../shared/types.js";
import { CHANNELS } from "../../shared/channels.js";
import { LoopButton } from "./LoopButton.js";
import { classNames } from "../utils.js";

export const NewsroomRundownTable = memo(
  function NewsroomRundownTable({ snapshot }: { snapshot: AppSnapshot }): ReactElement {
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
                <th>Ready</th>
                <th>MOS</th>
                <th>Loop</th>
                <th>Cue/Play</th>
                <th>Ch</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.newsroom.items.length ? (
                snapshot.newsroom.items.map((item) => {
                  const object = snapshot.mos.objects.find((object) => object.objID === item.objID);
                  const ready = Boolean(object?.objAir === "READY" && object.objDur > 0);
                  return (
                    <NewsroomRow
                      key={item.runtimeID}
                      item={item}
                      ready={ready}
                      selected={snapshot.newsroom.selectedStoryId === item.runtimeID}
                    />
                  );
                })
              ) : (
                <tr className="newsroom-table-empty">
                  <td colSpan={8}>{snapshot.mos.loadingRundownId ? "Loading Octopus rundown" : "No MOS object items loaded"}</td>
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
    a.snapshot.mos.objects === b.snapshot.mos.objects &&
    a.snapshot.mos.selectedRundownId === b.snapshot.mos.selectedRundownId &&
    a.snapshot.mos.selectedRundownSlug === b.snapshot.mos.selectedRundownSlug &&
    a.snapshot.mos.loadingRundownId === b.snapshot.mos.loadingRundownId
);

export const NewsroomRow = memo(function NewsroomRow({
  item,
  selected,
  ready
}: {
  item: NewsroomRundownItem;
  selected: boolean;
  ready: boolean;
}): ReactElement {
  const target = { runtimeID: item.runtimeID, storyID: item.storyID, itemID: item.itemID, objID: item.objID };
  const available = item.online && Boolean(item.assignedChannel);
  return (
    <tr
      data-item-id={item.runtimeID}
      className={classNames(item.skipped && "skipped", selected && "selected")}
      onClick={() => void window.tria.selectNewsroomStory(target)}
    >
      <td>{item.item || "-"}</td>
      <td className="clip-cell" title={item.storySlug}>
        {item.storySlug || "-"}
        {item.validationWarning && <AlertTriangle className="newsroom-validation-warning" size={14} aria-label={item.validationWarning} />}
      </td>
      <td className={classNames("clip-cell", item.online ? "online" : "offline")} title={item.clipName}>
        {item.clipName || "-"}
      </td>
      <td className={ready ? "online" : "offline"}>{ready ? "READY" : "NOT READY"}</td>
      <td>{item.state === "playing" ? "PLAY" : item.state === "cued" ? "CUE" : ready ? "READY" : "NOT READY"}</td>
      <td>
        <LoopButton
          key={JSON.stringify([item.assignedChannel, item.commandId])}
          label={item.clipName}
          preference={item.loop}
          feedback={item.loopFeedback}
          onChange={(enabled) => void window.tria.setNewsroomStoryLoop(target, enabled)}
        />
      </td>
      <td>
        <div className="newsroom-playback">
          <button
            className="text-button"
            disabled={!available}
            onClick={(event) => {
              event.stopPropagation();
              void window.tria.cueNewsroomStory(target);
            }}
          >
            Cue
          </button>
          <button
            className="text-button"
            disabled={!available}
            onClick={(event) => {
              event.stopPropagation();
              void window.tria.playNewsroomStory(target);
            }}
          >
            Play
          </button>
        </div>
      </td>
      <td>
        <div className="newsroom-channels">
          {CHANNELS.map((channel) => (
            <button
              key={channel}
              className={classNames("channel-chip", item.assignedChannel === channel && "selected")}
              aria-pressed={item.assignedChannel === channel}
              title={item.assignedChannel === channel ? "Clear assignment" : "Assign " + channel}
              onClick={(event) => {
                event.stopPropagation();
                void window.tria.assignNewsroomStoryChannel(target, channel);
              }}
            >
              {channel}
            </button>
          ))}
        </div>
      </td>
    </tr>
  );
});
