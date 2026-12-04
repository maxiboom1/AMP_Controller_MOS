import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement } from "react";
import { CHANNELS } from "../../shared/channels.js";
import { channelFitVariables } from "../../shared/channelLayout.js";
import type { AppSnapshot } from "../../shared/types.js";
import type { UiStyleValues } from "../../shared/uiStyles.js";
import { ChannelsHeader } from "./ChannelsHeader.js";
import { PlayerPanel } from "./PlayerPanel.js";

export function ChannelsPanel({
  players,
  frameRate,
  values
}: {
  players: AppSnapshot["players"];
  frameRate: number;
  values: UiStyleValues;
}): ReactElement {
  const container = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const node = container.current;
    if (!node) return;
    const measure = () => setHeight(node.clientHeight);
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    measure();
    return () => observer.disconnect();
  }, []);
  const style = useMemo(() => channelFitVariables(values, height / 4) as CSSProperties, [values, height]);
  return (
    <section className="players-column" aria-label="Players">
      <ChannelsHeader />
      <div ref={container} className="players-scroll" style={style}>
        {CHANNELS.map((channel) => (
          <PlayerPanel key={channel} player={players[channel]} frameRate={frameRate} channel={channel} />
        ))}
      </div>
    </section>
  );
}
