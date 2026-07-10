import type { ReactElement } from "react";
import type { AppSnapshot } from "../../shared/types.js";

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
              <th>#</th>
              <th>Story</th>
              <th>VTR</th>
              <th>Story ID</th>
            </tr>
          </thead>
          <tbody>
            {snapshot.mos.rundownStories.length === 0 ? (
              <tr className="newsroom-table-empty">
                <td colSpan={4}>{snapshot.mos.loadingRundownId ? "Loading Octopus rundown" : "No stories loaded"}</td>
              </tr>
            ) : (
              snapshot.mos.rundownStories.map((story, index) => (
                <tr key={`${story.storyID || story.storySlug}-${index}`}>
                  <td>{story.storyNum || String(index + 1)}</td>
                  <td className="clip-cell">{story.storySlug || "(no story name)"}</td>
                  <td>{story.mosVtrChannel || "-"}</td>
                  <td>{story.storyID || "-"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
