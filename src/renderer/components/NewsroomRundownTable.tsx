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
          <span>Read-only rundown</span>
        </div>
        <div className="newsroom-table-wrap">
          <table className="newsroom-table">
            <thead>
              <tr>
                <th>Item</th>
                <th>Story</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.newsroom.items.length === 0 ? (
                <tr className="newsroom-table-empty">
                  <td colSpan={2}>{snapshot.mos.loadingRundownId ? "Loading Octopus rundown" : "No stories loaded"}</td>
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
    </tr>
  );
});
