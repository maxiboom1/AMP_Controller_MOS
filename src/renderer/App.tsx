import { Plug, Radio, Settings, Unplug } from "lucide-react";
import type { CSSProperties, ReactElement } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CHANNELS } from "../shared/channels.js";
import { createPlaylistItem, hasClipName, removePlaylistItem } from "../shared/listState.js";
import type { AppSettings, AppSnapshot, InventoryClip, PersistedState, PlaylistItem } from "../shared/types.js";
import { InventoryPanel } from "./components/InventoryPanel.js";
import { NewsroomRundownTable } from "./components/NewsroomRundownTable.js";
import { OctopusRundownsPanel } from "./components/OctopusRundownsPanel.js";
import { ChannelsPanel } from "./components/ChannelsPanel.js";
import type { AppMode } from "./components/ModeSelector.js";
import { RundownTable } from "./components/RundownTable.js";
import { SettingsDialog } from "./components/SettingsDialog.js";
import { ConnectionIndicator } from "./components/ConnectionIndicator.js";
import { SplashOverlay } from "./components/SplashOverlay.js";
import {
  useChannelPlayShortcuts,
  useNewsroomShortcuts,
  usePlaylistShortcuts,
  useSelectedItemAutoScroll
} from "./hooks/usePlaylistShortcuts.js";
import { subscribeToSnapshots } from "./snapshotSubscription.js";
import { deriveMosUiState } from "./mosUiState.js";
import { classNames } from "./utils.js";
import { InterfaceStyleEditor } from "./components/InterfaceStyleEditor.js";
import { useInterfacePreferences } from "./hooks/useInterfacePreferences.js";
import { clampPaneWidths, MINIMUM_LIST_WIDTH } from "../shared/uiLayout.js";
import { FACTORY_STYLE_VALUES } from "../shared/uiStyles.js";
import { AssignmentSnapshotContext, InterfaceLayoutContext } from "./components/TableHeaders.js";
import { ResizeGrip } from "./components/ResizeGrip.js";

export function App(): ReactElement {
  const styling = useInterfacePreferences();
  const [editorOpen, setEditorOpen] = useState(false);
  const [viewport, setViewport] = useState(window.innerWidth);
  useEffect(() => {
    const resize = () => setViewport(window.innerWidth);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const paneSizes = clampPaneWidths(
    Number(styling.values["channel-width"] ?? FACTORY_STYLE_VALUES["channel-width"]),
    Number(styling.values["source-width"] ?? FACTORY_STYLE_VALUES["source-width"]),
    viewport
  );
  const layoutContext = useMemo(
    () => ({ widths: styling.columnWidths, resize: styling.resizeColumn, available: viewport - paneSizes.channel - paneSizes.source }),
    [styling.columnWidths, styling.resizeColumn, viewport, paneSizes.channel, paneSizes.source]
  );
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draftSettings, setDraftSettings] = useState<AppSettings | null>(null);
  const [appMode, setAppMode] = useState<AppMode | null>(null);
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
  const [showSplash, setShowSplash] = useState(true);
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;

  useEffect(() => {
    const timer = window.setTimeout(() => setShowSplash(false), 3200);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const offSnapshot = subscribeToSnapshots(window.tria, (next) => {
      setSnapshot(next);
      setDraftSettings((current) => current ?? next.settings);
      setAppMode((current) => current ?? "newsroom");
    });
    const offMenu = window.tria.onMenuAction((action) => {
      if (action === "settings") {
        setSettingsOpen(true);
      }
    });
    return () => {
      offSnapshot();
      offMenu();
    };
  }, []);

  const saveState = useCallback(async (state: PersistedState) => {
    await window.tria.saveState(state);
  }, []);

  const updatePlaylist = useCallback(
    (playlist: PlaylistItem[], selectedItemId = snapshotRef.current?.state.selectedItemId ?? null) => {
      const snapshot = snapshotRef.current;
      if (!snapshot) {
        return;
      }
      void saveState({
        ...snapshot.state,
        playlist,
        selectedItemId
      });
    },
    [saveState]
  );

  const addClipToPlaylist = useCallback(
    (clip: InventoryClip) => {
      const snapshot = snapshotRef.current;
      if (!snapshot) {
        return;
      }
      const existing = snapshot.state.playlist.find(
        (item) => item.clipName.trim().toLocaleLowerCase() === clip.name.trim().toLocaleLowerCase()
      );
      if (existing || hasClipName(snapshot.state.playlist, clip.name)) {
        void window.tria.notify(`${clip.name} is already in the list`);
        void saveState({
          ...snapshot.state,
          selectedItemId: existing?.id ?? snapshot.state.selectedItemId
        });
        return;
      }

      const item = createPlaylistItem(clip);
      void saveState({
        ...snapshot.state,
        playlist: [...snapshot.state.playlist, item],
        selectedItemId: item.id
      });
    },
    [saveState]
  );

  const removeClipFromPlaylist = useCallback(
    (itemId: string) => {
      const snapshot = snapshotRef.current;
      if (!snapshot) {
        return;
      }

      const playlist = removePlaylistItem(snapshot.state.playlist, itemId);
      void saveState({
        ...snapshot.state,
        playlist,
        selectedItemId: snapshot.state.selectedItemId === itemId ? null : snapshot.state.selectedItemId
      });
    },
    [saveState]
  );

  const loadMosRundown = useCallback(async (roID: string) => {
    await window.tria.loadMosRundown(roID);
  }, []);

  const removeOfflineMosRundown = useCallback(async (roID: string) => {
    await window.tria.removeOfflineMosRundown(roID);
  }, []);

  useEffect(() => {
    if (appMode)
      void window.tria.setListContext({ mode: appMode, roID: appMode === "newsroom" ? (snapshot?.mos.selectedRundownId ?? "") : "" });
  }, [appMode, snapshot?.mos.selectedRundownId]);
  usePlaylistShortcuts(snapshot, saveState, updatePlaylist, appMode === "manual" && !settingsOpen);
  useNewsroomShortcuts(snapshot, appMode === "newsroom" && !settingsOpen);
  useChannelPlayShortcuts(snapshot, !settingsOpen);
  useSelectedItemAutoScroll(appMode === "manual" ? snapshot?.state.selectedItemId : snapshot?.newsroom.selectedStoryId);

  if (!snapshot || !draftSettings || !appMode) {
    return (
      <>
        <div className="boot">Tria Controller</div>
        {showSplash && <SplashOverlay />}
      </>
    );
  }

  const connectedCount = CHANNELS.filter((channel) => snapshot.players[channel].connection === "connected").length;
  const isConnected = snapshot.connectionRequested;
  const workingFolderTitle = snapshot.settings.workingFolder.trim() || snapshot.inventory.selectedFolder || "Clips";
  const hasTriaError = CHANNELS.some((channel) => snapshot.players[channel].connection === "error");
  const triaIndicatorState = connectedCount === 4 ? "ok" : isConnected || hasTriaError ? "error" : "disabled";
  const tallyIndicatorState = !snapshot.tally.enabled ? "disabled" : snapshot.tally.clientCount > 0 ? "ok" : "error";
  const mosUi = deriveMosUiState(snapshot.mos);
  const selectedRundown = snapshot.mos.availableRundowns.find((rundown) => rundown.roID === snapshot.mos.selectedRundownId);
  const selectedRundownOffline = Boolean(selectedRundown && !selectedRundown.online);

  return (
    <InterfaceLayoutContext.Provider value={layoutContext}>
      <AssignmentSnapshotContext.Provider value={snapshot}>
        <div
          className="app-shell"
          style={
            {
              ...styling.style,
              "--ui-channel-width": `${paneSizes.channel}px`,
              "--ui-source-width": `${paneSizes.source}px`
            } as CSSProperties
          }
        >
          <header className="top-bar">
            <div className="top-left">
              <div className="brand">Tria Controller</div>
            </div>
            <div className="top-actions">
              <button
                className={classNames("text-button", isConnected && "connected")}
                onClick={() => void (isConnected ? window.tria.disconnect() : window.tria.connect())}
                title={isConnected ? "Disconnect" : "Connect"}
              >
                {isConnected ? <Unplug size={15} /> : <Plug size={15} />}
                {isConnected ? `Connected ${connectedCount}/4` : "Connect"}
              </button>
              <button
                className={classNames("text-button", mosUi.indicatorState === "ok" && "connected", mosUi.hasError && "danger")}
                onClick={() => void (mosUi.active ? window.tria.disconnectMos() : window.tria.connectMos())}
                title={mosUi.active ? "Disconnect MOS" : "Connect MOS"}
              >
                <Radio size={15} />
                {mosUi.label}
              </button>
              <button className="icon-button" title="Settings" onClick={() => setSettingsOpen(true)}>
                <Settings size={17} />
              </button>
            </div>
          </header>

          <main className="workspace" dir="ltr">
            <ChannelsPanel players={snapshot.players} frameRate={snapshot.settings.frameRate} values={styling.values} />

            {appMode === "manual" ? (
              <RundownTable
                snapshot={snapshot}
                draggingItemId={draggingItemId}
                setDraggingItemId={setDraggingItemId}
                updatePlaylist={updatePlaylist}
                addClipToPlaylist={addClipToPlaylist}
                removeClipFromPlaylist={removeClipFromPlaylist}
              />
            ) : (
              <NewsroomRundownTable snapshot={snapshot} />
            )}

            {appMode === "manual" ? (
              <InventoryPanel
                snapshot={snapshot}
                title={workingFolderTitle}
                addClipToPlaylist={addClipToPlaylist}
                mode={appMode}
                onModeChange={setAppMode}
              />
            ) : (
              <OctopusRundownsPanel
                snapshot={snapshot}
                mode={appMode}
                onModeChange={setAppMode}
                onLoadRundown={loadMosRundown}
                onRemoveOfflineRundown={removeOfflineMosRundown}
              />
            )}
            <ResizeGrip
              className="pane-resizer channel-pane-resizer"
              label="Resize Channels pane"
              value={paneSizes.channel}
              min={280}
              max={viewport - paneSizes.source - MINIMUM_LIST_WIDTH}
              onChange={(width) => styling.change("channel-width", width)}
            />
            <ResizeGrip
              className="pane-resizer source-pane-resizer"
              label="Resize sidebar pane"
              value={paneSizes.source}
              min={160}
              max={viewport - paneSizes.channel - MINIMUM_LIST_WIDTH}
              direction={-1}
              onChange={(width) => styling.change("source-width", width)}
            />
          </main>

          <footer className={classNames("status-footer", snapshot.status.level)}>
            <div className="status-main">
              <span>{connectedCount}/4 connected</span>
              <span>v{snapshot.appVersion}</span>
              {selectedRundownOffline && <strong className="footer-offline-warning">Rundown is offline!</strong>}
              <span title={snapshot.status.details || snapshot.status.text}>{snapshot.status.text}</span>
              {snapshot.connectionRequested && snapshot.inventory.source === "amp" && (
                <span className="footer-offline-warning">OpenGear unavailable; using AMP inventory every 30 seconds.</span>
              )}
              {snapshot.inventory.stale && (
                <span className={snapshot.connectionRequested ? "footer-offline-warning" : undefined}>
                  {snapshot.connectionRequested ? "Inventory unavailable; showing cached list." : "Inventory cached/stale"}
                </span>
              )}
            </div>
            <div className="footer-indicators" aria-label="System indicators">
              <ConnectionIndicator
                label="OpenGear"
                state={
                  snapshot.openGear.ready
                    ? "ok"
                    : !snapshot.connectionRequested
                      ? "disabled"
                      : snapshot.openGear.state === "error"
                        ? "error"
                        : "pending"
                }
                title={`${snapshot.openGear.endpoint || `${snapshot.settings.triaIp}:5254`} | ${snapshot.openGear.ready ? "ready" : snapshot.connectionRequested && snapshot.openGear.state === "error" ? "error; reconnecting every 5 seconds" : snapshot.openGear.state} | Last inventory: ${snapshot.openGear.lastInventoryAt ?? "none"}`}
              />
              <ConnectionIndicator label="MOS" state={mosUi.indicatorState} title={mosUi.title} />
              <ConnectionIndicator label="AMP" state={triaIndicatorState} title="AMP transport connection" />
              <ConnectionIndicator label="TSL" state={tallyIndicatorState} title={snapshot.tally.lastMessage || "TSL"} />
            </div>
          </footer>

          {editorOpen && styling.state && (
            <InterfaceStyleEditor
              state={styling.state}
              values={styling.values}
              status={styling.status}
              onChange={styling.change}
              onChangeMany={styling.changeMany}
              onClose={() => setEditorOpen(false)}
              onReset={styling.reset}
              onRetry={styling.retry}
            />
          )}
          {settingsOpen && (
            <SettingsDialog
              settings={draftSettings}
              tally={snapshot.tally}
              mosStatus={snapshot.mos}
              onClose={() => setSettingsOpen(false)}
              onShowEditor={() => {
                setSettingsOpen(false);
                setEditorOpen(true);
              }}
              onChange={setDraftSettings}
              onClearTallyMessages={async () => {
                await window.tria.clearTallyMessages();
              }}
              onSave={async () => {
                await window.tria.saveSettings(draftSettings);
                setSettingsOpen(false);
              }}
            />
          )}
          {showSplash && <SplashOverlay />}
        </div>
      </AssignmentSnapshotContext.Provider>
    </InterfaceLayoutContext.Provider>
  );
}
