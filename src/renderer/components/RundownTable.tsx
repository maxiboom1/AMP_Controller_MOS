import { LoopButton } from "./LoopButton.js";
import { GripVertical, Trash2 } from "lucide-react";
import { memo, useCallback, useRef } from "react";
import { CHANNELS } from "../../shared/channels.js";
import type { Dispatch, ReactElement, SetStateAction } from "react";
import { isShortClip } from "../../shared/clipDuration.js";
import { reorderPlaylist } from "../../shared/listState.js";
import { isLoadedOnAirPlaylistItem } from "../../shared/onAirGuard.js";
import type { AppSnapshot, InventoryClip, PlaylistItem } from "../../shared/types.js";
import { classNames } from "../utils.js";
import { FittedTable } from "./TableHeaders.js";
import { AutoCueHoldButton } from "./AutoCueHoldButton.js";
import type { CSSProperties } from "react";

export const RundownTable = memo(
  function RundownTable({
    snapshot,
    draggingItemId,
    setDraggingItemId,
    updatePlaylist,
    addClipToPlaylist,
    removeClipFromPlaylist
  }: {
    snapshot: AppSnapshot;
    draggingItemId: string | null;
    setDraggingItemId: Dispatch<SetStateAction<string | null>>;
    updatePlaylist: (playlist: PlaylistItem[], selectedItemId?: string | null) => void;
    addClipToPlaylist: (clip: InventoryClip) => void;
    removeClipFromPlaylist: (itemId: string) => void;
  }): ReactElement {
    const latest = useRef(snapshot);
    latest.current = snapshot;
    const dropItem = useCallback(
      (fromId: string, clipId: string, beforeId: string) => {
        const current = latest.current;
        if (fromId && fromId !== beforeId) {
          updatePlaylist(reorderPlaylist(current.state.playlist, fromId, beforeId), fromId);
          return;
        }
        const clip = current.inventory.clips.find((entry) => entry.id === clipId);
        if (clip) addClipToPlaylist(clip);
      },
      [updatePlaylist, addClipToPlaylist]
    );
    return (
      <section className="list-column" aria-label="Operator list">
        <div
          className="rundown-table-wrap"
          onWheel={(event) => {
            const target = event.currentTarget.querySelector("tbody");
            if (!target || target.scrollHeight <= target.clientHeight) {
              return;
            }

            event.preventDefault();
            target.scrollTop += event.deltaY;
          }}
          onDragOver={(event) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = event.dataTransfer.types.includes("application/x-tria-playlist") ? "move" : "copy";
          }}
          onDrop={(event) => {
            event.preventDefault();
            const fromId = event.dataTransfer.getData("application/x-tria-playlist");
            if (fromId) {
              updatePlaylist(reorderPlaylist(snapshot.state.playlist, fromId, null), fromId);
              setDraggingItemId(null);
              return;
            }
            const clipId = event.dataTransfer.getData("application/x-tria-clip");
            const clip = snapshot.inventory.clips.find((entry) => entry.id === clipId);
            if (clip) {
              addClipToPlaylist(clip);
            }
          }}
        >
          <FittedTable mode="manual" className="rundown-table">
            <tbody>
              {snapshot.state.playlist.map((item) => {
                const player = item.assignedChannel ? snapshot.players[item.assignedChannel] : null;
                const onAirGuarded = Boolean(snapshot.settings.onAirGuardEnabled && player && isLoadedOnAirPlaylistItem(item, player));

                return (
                  <RundownRow
                    key={item.id}
                    item={item}
                    playingColor={snapshot.settings.operator?.colorPlayingItems ? snapshot.settings.operator.playingItemColor : undefined}
                    selected={snapshot.state.selectedItemId === item.id}
                    dragging={draggingItemId === item.id}
                    short={isShortClip(item.duration, snapshot.settings.shortClipThresholdSeconds, snapshot.settings.frameRate)}
                    onAirGuarded={onAirGuarded}
                    setDraggingItemId={setDraggingItemId}
                    dropItem={dropItem}
                    removeClipFromPlaylist={removeClipFromPlaylist}
                  />
                );
              })}
            </tbody>
          </FittedTable>
        </div>
      </section>
    );
  },
  (a, b) =>
    a.snapshot.state === b.snapshot.state &&
    a.snapshot.inventory === b.snapshot.inventory &&
    a.snapshot.settings === b.snapshot.settings &&
    a.draggingItemId === b.draggingItemId &&
    a.updatePlaylist === b.updatePlaylist &&
    a.addClipToPlaylist === b.addClipToPlaylist &&
    a.removeClipFromPlaylist === b.removeClipFromPlaylist &&
    CHANNELS.every(
      (id) =>
        a.snapshot.players[id].onAir === b.snapshot.players[id].onAir &&
        a.snapshot.players[id].loadedPath === b.snapshot.players[id].loadedPath
    )
);

const RundownRow = memo(function RundownRow({
  item,
  playingColor,
  selected,
  dragging,
  short,
  onAirGuarded,
  setDraggingItemId,
  dropItem,
  removeClipFromPlaylist
}: {
  item: PlaylistItem;
  playingColor?: string;
  selected: boolean;
  dragging: boolean;
  short: boolean;
  onAirGuarded: boolean;
  setDraggingItemId: Dispatch<SetStateAction<string | null>>;
  dropItem: (fromId: string, clipId: string, beforeId: string) => void;
  removeClipFromPlaylist: (itemId: string) => void;
}): ReactElement {
  return (
    <tr
      data-item-id={item.id}
      style={item.state === "playing" && playingColor ? ({ "--playing-item-color": playingColor } as CSSProperties) : undefined}
      draggable
      title={onAirGuarded && item.assignedChannel ? `OnAir Warning: channel ${item.assignedChannel} is on-air` : undefined}
      className={classNames(
        selected && "selected",
        dragging && "dragging",
        short && "short-clip",
        !item.online && "offline",
        onAirGuarded && "on-air-guarded",
        item.state === "playing" && Boolean(playingColor) && "playing-highlight"
      )}
      onClick={() => void window.tria.selectPlaylistItem(item.id)}
      onDragStart={(event) => {
        setDraggingItemId(item.id);
        event.dataTransfer.setData("application/x-tria-playlist", item.id);
        event.dataTransfer.effectAllowed = "move";
      }}
      onDragEnd={() => setDraggingItemId(null)}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = event.dataTransfer.types.includes("application/x-tria-playlist") ? "move" : "copy";
      }}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        const fromId = event.dataTransfer.getData("application/x-tria-playlist");
        dropItem(fromId, event.dataTransfer.getData("application/x-tria-clip"), item.id);
      }}
    >
      <td className="drag-cell">
        <GripVertical size={15} />
      </td>
      <td className="clip-cell" title={item.clipName}>
        {item.clipName}
      </td>
      <td>
        <LoopButton
          key={JSON.stringify([item.assignedChannel, item.fullPath])}
          preference={item.loop}
          feedback={item.loopFeedback}
          label={item.clipName}
          onChange={(enabled) => void window.tria.setLoop(item.id, enabled)}
        />
      </td>
      <td>
        <AutoCueHoldButton
          enabled={item.autoCueHold === true}
          onChange={(enabled) => void window.tria.setAutoCueHold("manual", item.id, enabled)}
        />
      </td>
      <td>{item.state === "idle" ? null : <span className={classNames("state-pill", item.state)}>{item.state.toUpperCase()}</span>}</td>
      <td>
        <span className="channel-chip">{item.assignedChannel ?? "-"}</span>
      </td>
      <td>
        <button
          className="mini-icon danger"
          title="Remove from list"
          onClick={(event) => {
            event.stopPropagation();
            removeClipFromPlaylist(item.id);
          }}
        >
          <Trash2 size={14} />
        </button>
      </td>
    </tr>
  );
});
