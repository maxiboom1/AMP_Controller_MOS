import { memo } from "react";
import type { CSSProperties, ReactElement } from "react";
import type { AppSnapshot, NewsroomRundownItem } from "../../shared/types.js";
import { LoopButton } from "./LoopButton.js";
import { classNames } from "../utils.js";
import { FittedTable } from "./TableHeaders.js";
import { AutoCueHoldButton } from "./AutoCueHoldButton.js";

export const NewsroomRundownTable = memo(
  function NewsroomRundownTable({ snapshot }: { snapshot: AppSnapshot }): ReactElement {
    const title = snapshot.mos.selectedRundownSlug || snapshot.mos.selectedRundownId || "Select an Octopus rundown";
    return (
      <section className="list-column" aria-label="Octopus rundown stories">
        <div className="newsroom-table-wrap">
          <FittedTable mode="newsroom" className="newsroom-table" label={title}>
            <tbody>
              {snapshot.newsroom.items.length ? (
                snapshot.newsroom.items.map((item) => (
                  <NewsroomRow
                    key={item.runtimeID}
                    item={item}
                    selected={snapshot.newsroom.selectedStoryId === item.runtimeID}
                    playingColor={snapshot.settings.operator?.colorPlayingItems ? snapshot.settings.operator.playingItemColor : undefined}
                  />
                ))
              ) : (
                <tr className="newsroom-table-empty">
                  <td colSpan={7}>
                    {snapshot.mos.loadingRundownId
                      ? "Loading rundown…"
                      : !snapshot.mos.selectedRundownId
                        ? "Select a rundown"
                        : "No MOS object items in this rundown"}
                  </td>
                </tr>
              )}
            </tbody>
          </FittedTable>
        </div>
      </section>
    );
  },
  (a, b) =>
    a.snapshot.settings.operator === b.snapshot.settings.operator &&
    a.snapshot.newsroom === b.snapshot.newsroom &&
    a.snapshot.mos.selectedRundownId === b.snapshot.mos.selectedRundownId &&
    a.snapshot.mos.selectedRundownSlug === b.snapshot.mos.selectedRundownSlug &&
    a.snapshot.mos.loadingRundownId === b.snapshot.mos.loadingRundownId
);

export const NewsroomRow = memo(function NewsroomRow({
  item,
  selected,
  playingColor
}: {
  item: NewsroomRundownItem;
  selected: boolean;
  playingColor?: string;
}): ReactElement {
  const target = { runtimeID: item.runtimeID, storyID: item.storyID, itemID: item.itemID, objID: item.objID };
  return (
    <tr
      data-item-id={item.runtimeID}
      className={classNames(
        item.skipped && "skipped",
        selected && "selected",
        item.state === "playing" && Boolean(playingColor) && "playing-highlight"
      )}
      style={item.state === "playing" && playingColor ? ({ "--playing-item-color": playingColor } as CSSProperties) : undefined}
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
      <td>
        <AutoCueHoldButton
          enabled={item.autoCueHold === true}
          onChange={(enabled) => void window.tria.setAutoCueHold("newsroom", item.runtimeID, enabled)}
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
