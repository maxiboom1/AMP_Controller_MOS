import type { ReactElement } from "react";

export type AppMode = "manual" | "newsroom";

export function ChannelsHeader(): ReactElement {
  return (
    <div className="players-header">
      <span>Available channels</span>
    </div>
  );
}
