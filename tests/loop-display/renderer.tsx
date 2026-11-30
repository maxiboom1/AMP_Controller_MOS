import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { RundownTable } from "../../src/renderer/components/RundownTable.js";
import { NewsroomRundownTable } from "../../src/renderer/components/NewsroomRundownTable.js";
import { LoopButton } from "../../src/renderer/components/LoopButton.js";
import type { AppApi, AppSnapshot, ChannelId, LoopFeedback } from "../../src/shared/types.js";
import "../../src/renderer/styles.css";

const root = createRoot(document.getElementById("root")!);
const commands: { kind: string; enabled: boolean }[] = [];
const noop = (): void => {};
window.tria = {
  setLoop: async (_id, enabled) => commands.push({ kind: "Manual", enabled }),
  setNewsroomStoryLoop: async (_id, enabled) => commands.push({ kind: "Newsroom", enabled })
} as unknown as AppApi;

interface Fixture {
  preference: boolean;
  feedback?: LoopFeedback;
  clip?: string;
  channel?: ChannelId;
  hidden?: boolean;
}
function render({ preference, feedback, clip = "CLIP", channel = "A", hidden = false }: Fixture): void {
  const snapshot = {
    settings: { frameRate: 25, shortClipThresholdSeconds: 10, onAirGuardEnabled: false },
    inventory: { clips: [] },
    players: { A: {}, B: {}, C: {}, D: {} },
    state: {
      playlist: [
        {
          id: "row",
          clipName: clip,
          fullPath: `IMPORTS/${clip}`,
          loop: preference,
          loopFeedback: feedback,
          assignedChannel: channel,
          state: "idle"
        }
      ]
    },
    mos: { objects: [{ objID: "o1", objAir: "READY", objDur: 500 }] },
    newsroom: {
      selectedStoryId: "row",
      items: [
        {
          runtimeID: "row",
          storyID: "story",
          itemID: "item",
          objID: "o1",
          storySlug: "Story",
          item: "1",
          skipped: false,
          clipName: clip,
          commandId: clip,
          loop: preference,
          loopFeedback: feedback,
          assignedChannel: channel,
          state: "idle",
          online: true
        }
      ]
    }
  } as unknown as AppSnapshot;
  flushSync(() =>
    root.render(
      <StrictMode>
        {!hidden && (
          <>
            <div id="manual">
              <RundownTable
                snapshot={snapshot}
                draggingItemId={null}
                setDraggingItemId={noop}
                updatePlaylist={noop}
                addClipToPlaylist={noop}
                removeClipFromPlaylist={noop}
              />
            </div>
            <div id="newsroom">
              <NewsroomRundownTable snapshot={snapshot} />
            </div>
            <div id="player">
              <LoopButton player preference={preference} feedback={feedback} label="channel A" onChange={noop} />
            </div>
          </>
        )}
      </StrictMode>
    )
  );
}
Object.assign(window, { loopFixture: { render, commands } });
render({ preference: false });
