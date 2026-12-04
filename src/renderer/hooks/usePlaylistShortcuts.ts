import { nextLoop } from "../../shared/loop.js";
import { useCallback, useEffect, useRef } from "react";
import { CHANNELS } from "../../shared/channels.js";
import { assignItemToChannel } from "../../shared/listState.js";
import type { AppSnapshot, ChannelId, PersistedState, PlaylistItem } from "../../shared/types.js";
import { isEditableTarget } from "../utils.js";

export function useChannelPlayShortcuts(snapshot: AppSnapshot | null, enabled = true): void {
  const current = useRef(snapshot);
  current.current = snapshot;
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      const snapshot = current.current;
      if (
        !enabled ||
        !snapshot ||
        event.defaultPrevented ||
        event.repeat ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        isEditableTarget(event.target) ||
        document.querySelector('[role="dialog"]')
      )
        return;
      const channel = CHANNELS.find((c) => snapshot.settings.shortcuts[`channelPlay${c}`] === event.code);
      if (channel) {
        event.preventDefault();
        void window.tria.playChannel(channel);
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [enabled]);
}

export function usePlaylistShortcuts(
  snapshot: AppSnapshot | null,
  saveState: (state: PersistedState) => Promise<void>,
  updatePlaylist: (playlist: PlaylistItem[], selectedItemId?: string | null) => void,
  enabled = true
): void {
  const handleShortcut = useCallback(
    (event: KeyboardEvent) => {
      if (
        !enabled ||
        !snapshot ||
        event.defaultPrevented ||
        (event.repeat && !["ArrowUp", "ArrowDown"].includes(event.code)) ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        isEditableTarget(event.target) ||
        document.querySelector('[role="dialog"]')
      ) {
        return;
      }

      const shortcuts = snapshot.settings.shortcuts;
      const selectedId = snapshot.state.selectedItemId;
      const code = event.code;
      const currentIndex = snapshot.state.playlist.findIndex((item) => item.id === selectedId);

      if (code === "ArrowUp" || code === "ArrowDown") {
        event.preventDefault();
        if (snapshot.state.playlist.length === 0) {
          return;
        }

        const fallbackIndex = code === "ArrowUp" ? snapshot.state.playlist.length - 1 : 0;
        const nextIndex =
          currentIndex === -1
            ? fallbackIndex
            : code === "ArrowUp"
              ? Math.max(0, currentIndex - 1)
              : Math.min(snapshot.state.playlist.length - 1, currentIndex + 1);
        void window.tria.selectPlaylistItem(snapshot.state.playlist[nextIndex].id);
        return;
      }

      if (code === shortcuts.cue && selectedId) {
        event.preventDefault();
        void window.tria.cueItem(selectedId);
      }
      if (code === shortcuts.play && selectedId) {
        event.preventDefault();
        void window.tria.playItem(selectedId);
      }
      if (code === shortcuts.loop && selectedId) {
        event.preventDefault();
        const item = snapshot.state.playlist.find((entry) => entry.id === selectedId);
        if (item) {
          void window.tria.setLoop(selectedId, nextLoop(item.loop, item.loopFeedback));
        }
      }

      const assignment = CHANNELS.map(
        // Assignment and Auto off act on the selected list item, never a player.
        (channel) => [shortcuts[`assign${channel}` as keyof typeof shortcuts], channel] as [string, ChannelId]
      );
      const match = assignment.find(([shortcut]) => shortcut === code);
      if (code === shortcuts.autoOff && selectedId) {
        event.preventDefault();
        const item = snapshot.state.playlist.find((entry) => entry.id === selectedId);
        if (item) void window.tria.setAutoCueHold("manual", selectedId, !item.autoCueHold);
      }
      if (match && selectedId) {
        event.preventDefault();
        updatePlaylist(assignItemToChannel(snapshot.state.playlist, selectedId, match[1]), selectedId);
      }
    },
    [enabled, saveState, snapshot, updatePlaylist]
  );

  const shortcutRef = useRef(handleShortcut);
  shortcutRef.current = handleShortcut;
  useEffect(() => {
    const listener = (event: KeyboardEvent) => shortcutRef.current(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
}

export function useSelectedItemAutoScroll(selectedItemId: string | null | undefined): void {
  useEffect(() => {
    if (!selectedItemId) {
      return;
    }

    const row = document.querySelector(`[data-item-id="${CSS.escape(selectedItemId)}"]`);
    row?.scrollIntoView({ block: "nearest" });
  }, [selectedItemId]);
}

export function useNewsroomShortcuts(snapshot: AppSnapshot | null, enabled = true): void {
  const handleShortcut = useCallback(
    (event: KeyboardEvent) => {
      if (
        !enabled ||
        !snapshot ||
        event.defaultPrevented ||
        (event.repeat && !["ArrowUp", "ArrowDown"].includes(event.code)) ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        isEditableTarget(event.target) ||
        document.querySelector('[role="dialog"]')
      ) {
        return;
      }

      const shortcuts = snapshot.settings.shortcuts;
      const selectedId = snapshot.newsroom.selectedStoryId;
      const selectedItem = snapshot.newsroom.items.find((item) => item.runtimeID === selectedId);
      const code = event.code;
      const currentIndex = snapshot.newsroom.items.findIndex((item) => item.runtimeID === selectedId);

      if (code === "ArrowUp" || code === "ArrowDown") {
        event.preventDefault();
        if (snapshot.newsroom.items.length === 0) {
          return;
        }

        const fallbackIndex = code === "ArrowUp" ? snapshot.newsroom.items.length - 1 : 0;
        const nextIndex =
          currentIndex === -1
            ? fallbackIndex
            : code === "ArrowUp"
              ? Math.max(0, currentIndex - 1)
              : Math.min(snapshot.newsroom.items.length - 1, currentIndex + 1);
        const next = snapshot.newsroom.items[nextIndex];
        void window.tria.selectNewsroomStory({
          runtimeID: next.runtimeID,
          storyID: next.storyID,
          itemID: next.itemID,
          objID: next.objID
        });
        return;
      }

      if (code === shortcuts.cue && selectedItem) {
        event.preventDefault();
        void window.tria.cueNewsroomStory(selectedItem);
      }
      if (code === shortcuts.play && selectedItem) {
        event.preventDefault();
        void window.tria.playNewsroomStory(selectedItem);
      }
      if (code === shortcuts.loop && selectedId) {
        event.preventDefault();
        const item = snapshot.newsroom.items.find((entry) => entry.runtimeID === selectedId);
        if (item) {
          void window.tria.setNewsroomStoryLoop(item, nextLoop(item.loop, item.loopFeedback));
        }
      }

      const assignment = CHANNELS.map(
        (channel) => [shortcuts[`assign${channel}` as keyof typeof shortcuts], channel] as [string, ChannelId]
      );
      const match = assignment.find(([shortcut]) => shortcut === code);
      if (code === shortcuts.autoOff && selectedItem) {
        event.preventDefault();
        void window.tria.setAutoCueHold("newsroom", selectedItem.runtimeID, !selectedItem.autoCueHold);
      }
      if (match && selectedItem) {
        event.preventDefault();
        void window.tria.assignNewsroomStoryChannel(selectedItem, match[1]);
      }
    },
    [enabled, snapshot]
  );

  const shortcutRef = useRef(handleShortcut);
  shortcutRef.current = handleShortcut;
  useEffect(() => {
    const listener = (event: KeyboardEvent) => shortcutRef.current(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
}
