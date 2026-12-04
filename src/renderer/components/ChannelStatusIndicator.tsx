import type { ReactElement } from "react";
import type { PlayerState } from "../../shared/types.js";

export function ChannelStatusIndicator({ player }: { player: PlayerState }): ReactElement {
  const live = player.connection === "connected";
  const label = player.state.toUpperCase();
  const description = live ? `Channel ${player.channel}: ${label}` : `Channel ${player.channel}: last known ${label}; ${player.connection}`;
  return (
    <span className={`channel-status-indicator ${player.state}${live ? "" : " last-known"}`} aria-label={description} title={description}>
      {label}
    </span>
  );
}
