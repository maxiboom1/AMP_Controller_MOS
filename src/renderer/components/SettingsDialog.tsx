import { ListRestart, Terminal, X } from "lucide-react";
import type { ReactElement } from "react";
import { useEffect, useState } from "react";
import { CHANNELS } from "../../shared/channels.js";
import type { AppSettings, ChannelId, MosSettings, MosStatus, TallyRuntimeState } from "../../shared/types.js";
import { ConnectionIndicator } from "./ConnectionIndicator.js";
import { classNames } from "../utils.js";
import { OperatorSettingsPane } from "./OperatorSettingsPane.js";

type SettingsTab = "server" | "newsroom" | "tally" | "shortcuts" | "logging" | "interface" | "operator";
type MosDebugDirectionFilter = "all" | "rx" | "tx";

const tabs: Array<[SettingsTab, string]> = [
  ["server", "Server"],
  ["newsroom", "Newsroom"],
  ["tally", "Tally"],
  ["operator", "Operator"],
  ["shortcuts", "Shortcuts"],
  ["logging", "Logging"],
  ["interface", "Interface"]
];

export function SettingsDialog({
  settings,
  tally,
  mosStatus,
  onChange,
  onClearTallyMessages,
  onSave,
  onClose,
  onShowEditor
}: {
  settings: AppSettings;
  tally: TallyRuntimeState;
  mosStatus: MosStatus;
  onChange: (settings: AppSettings) => void;
  onClearTallyMessages: () => void;
  onSave: () => void;
  onClose: () => void;
  onShowEditor: () => void;
}): ReactElement {
  const [activeTab, setActiveTab] = useState<SettingsTab>("server");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [tallyAdvancedOpen, setTallyAdvancedOpen] = useState(false);
  const [mosDebugOpen, setMosDebugOpen] = useState(false);
  const [mosDebugDirection, setMosDebugDirection] = useState<MosDebugDirectionFilter>("all");
  const [mosDebugHideHeartbeats, setMosDebugHideHeartbeats] = useState(true);
  const shortcutEntries: Array<[keyof AppSettings["shortcuts"], string]> = [
    ["cue", "Cue"],
    ["play", "Play"],
    ["loop", "Loop"],
    ["assignA", "Assign A"],
    ["assignB", "Assign B"],
    ["assignC", "Assign C"],
    ["assignD", "Assign D"],
    ["channelPlayA", "Play channel A"],
    ["channelPlayB", "Play channel B"],
    ["channelPlayC", "Play channel C"],
    ["channelPlayD", "Play channel D"],
    ["autoOff", "Auto off"]
  ];
  const updateTallyChannel = (channel: ChannelId, value: number): void => {
    onChange({
      ...settings,
      tallyChannelIds: {
        ...settings.tallyChannelIds,
        [channel]: value
      }
    });
  };
  const updateMos = <Key extends keyof MosSettings>(key: Key, value: MosSettings[Key]): void => {
    onChange({
      ...settings,
      mos: {
        ...settings.mos,
        [key]: value
      }
    });
  };
  const mosEndpoints = [
    ["Media in", mosStatus.mediaListener],
    ["Media out", mosStatus.mediaClient],
    ["Rundown in", mosStatus.rundownListener],
    ["Rundown out", mosStatus.rundownClient]
  ] as const;
  const filteredMosDebugLog = mosStatus.debugLog.filter((entry) => {
    if (mosDebugHideHeartbeats && entry.messageType === "heartbeat") {
      return false;
    }
    if (mosDebugDirection === "all") {
      return true;
    }
    return entry.direction.toLowerCase() === mosDebugDirection;
  });

  useEffect(() => {
    if (!mosDebugOpen) {
      return;
    }
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setMosDebugOpen(false);
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [mosDebugOpen]);

  return (
    <div className="modal-backdrop">
      <section className="settings-modal">
        <div className="modal-head">
          <h2>Settings</h2>
          <button className="icon-button" title="Close" onClick={onClose}>
            <X size={17} />
          </button>
        </div>
        <div className="settings-body">
          <nav className="settings-tabs" aria-label="Settings sections">
            {tabs.map(([key, label]) => (
              <button key={key} className={classNames("settings-tab", activeTab === key && "selected")} onClick={() => setActiveTab(key)}>
                {label}
              </button>
            ))}
          </nav>

          <div className="settings-content">
            {activeTab === "server" && (
              <div className="settings-pane">
                <div className="settings-grid">
                  <label>
                    Tria IP
                    <input value={settings.triaIp} onChange={(event) => onChange({ ...settings, triaIp: event.target.value })} />
                  </label>
                  <label>
                    TCP Port
                    <input
                      type="number"
                      value={settings.port}
                      onChange={(event) => onChange({ ...settings, port: Number(event.target.value) })}
                    />
                  </label>
                  <label className="settings-wide">
                    Working Folder
                    <input
                      value={settings.workingFolder}
                      onChange={(event) => onChange({ ...settings, workingFolder: event.target.value })}
                    />
                  </label>
                </div>

                <button className="text-button settings-advanced-toggle" onClick={() => setAdvancedOpen((value) => !value)}>
                  {advancedOpen ? "Hide Advanced" : "Show Advanced"}
                </button>

                {advancedOpen && (
                  <div className="settings-grid advanced-grid">
                    <label>
                      Transport Poll ms
                      <input
                        type="number"
                        value={settings.transportPollMs}
                        onChange={(event) => onChange({ ...settings, transportPollMs: Number(event.target.value) })}
                      />
                    </label>
                    <label title="Used for timecode, remaining time, and short-clip calculations.">
                      Frame Rate
                      <input
                        type="number"
                        value={settings.frameRate}
                        onChange={(event) => onChange({ ...settings, frameRate: Number(event.target.value) })}
                      />
                    </label>
                    <label>
                      Short Clip Seconds
                      <input
                        type="number"
                        min="0"
                        value={settings.shortClipThresholdSeconds}
                        onChange={(event) => onChange({ ...settings, shortClipThresholdSeconds: Number(event.target.value) })}
                      />
                    </label>
                  </div>
                )}
              </div>
            )}

            {activeTab === "newsroom" && (
              <div className="settings-pane newsroom-settings-pane">
                <div className="settings-grid">
                  <label>
                    MOS ID
                    <input value={settings.mos.mosID} onChange={(event) => updateMos("mosID", event.target.value)} />
                  </label>
                  <label>
                    NCS ID
                    <input value={settings.mos.ncsID} onChange={(event) => updateMos("ncsID", event.target.value)} />
                  </label>
                  <label>
                    Octopus IP
                    <input value={settings.mos.octopusIp} onChange={(event) => updateMos("octopusIp", event.target.value)} />
                  </label>
                  <label>
                    Local Host
                    <input value={settings.mos.localHost} onChange={(event) => updateMos("localHost", event.target.value)} />
                  </label>
                  <label>
                    Media Lower Port
                    <input
                      type="number"
                      value={settings.mos.mediaPort}
                      onChange={(event) => updateMos("mediaPort", Number(event.target.value))}
                    />
                  </label>
                  <label>
                    Rundown Upper Port
                    <input
                      type="number"
                      value={settings.mos.rundownPort}
                      onChange={(event) => updateMos("rundownPort", Number(event.target.value))}
                    />
                  </label>
                  <label>
                    Reconnect ms
                    <input
                      type="number"
                      value={settings.mos.reconnectMs}
                      onChange={(event) => updateMos("reconnectMs", Number(event.target.value))}
                    />
                  </label>
                  <label className="settings-check">
                    <input
                      type="checkbox"
                      checked={settings.mos.replyToHeartbeats}
                      onChange={(event) => updateMos("replyToHeartbeats", event.target.checked)}
                    />
                    Reply to heartbeats
                  </label>

                  <label className="settings-check">
                    <input
                      type="checkbox"
                      checked={settings.showSkippedStories}
                      onChange={(event) => onChange({ ...settings, showSkippedStories: event.target.checked })}
                    />
                    Show skipped stories
                  </label>
                </div>

                <div className="settings-button-row">
                  <button className="text-button" onClick={() => setMosDebugOpen(true)}>
                    <Terminal size={15} />
                    Advanced MOS Console
                  </button>
                </div>
                <div className="settings-endpoint-footer" aria-label="MOS endpoint connections">
                  {mosEndpoints.map(([label, endpoint]) => (
                    <ConnectionIndicator
                      key={label}
                      label={label}
                      state={
                        endpoint.state === "connected"
                          ? "ok"
                          : endpoint.state === "connecting"
                            ? "pending"
                            : endpoint.state === "error"
                              ? "error"
                              : "disabled"
                      }
                      title={endpoint.lastMessage || label}
                    />
                  ))}
                </div>
              </div>
            )}

            {activeTab === "tally" && (
              <div className="settings-pane">
                <div className="settings-grid">
                  <label className="settings-check settings-wide">
                    <input
                      type="checkbox"
                      checked={settings.tallyEnabled}
                      onChange={(event) => onChange({ ...settings, tallyEnabled: event.target.checked })}
                    />
                    TSL Listener On
                  </label>
                  <label className="settings-check settings-wide">
                    <input
                      type="checkbox"
                      checked={settings.onAirGuardEnabled}
                      onChange={(event) => onChange({ ...settings, onAirGuardEnabled: event.target.checked })}
                    />
                    OnAir Warning
                  </label>
                  <label>
                    TSL Port
                    <input
                      type="number"
                      value={settings.tallyPort}
                      onChange={(event) => onChange({ ...settings, tallyPort: Number(event.target.value) })}
                    />
                  </label>
                  {CHANNELS.map((channel) => (
                    <label key={channel}>
                      Channel {channel} TSL ID
                      <input
                        type="number"
                        min="0"
                        value={settings.tallyChannelIds[channel]}
                        onChange={(event) => updateTallyChannel(channel, Number(event.target.value))}
                      />
                    </label>
                  ))}
                </div>

                <button className="text-button settings-advanced-toggle" onClick={() => setTallyAdvancedOpen((value) => !value)}>
                  {tallyAdvancedOpen ? "Hide Advanced" : "Show Advanced"}
                </button>

                {tallyAdvancedOpen && (
                  <section className="tsl-console" aria-label="Incoming TSL messages">
                    <div className="console-head">
                      <div className="settings-subhead">Incoming TSL messages</div>
                      <button className="text-button" onClick={onClearTallyMessages}>
                        Clear
                      </button>
                    </div>
                    {tally.recentMessages.length === 0 ? (
                      <div className="console-empty">No matching TSL messages</div>
                    ) : (
                      tally.recentMessages.map((message) => (
                        <div key={`${message.at}-${message.sourceId}-${message.text}`} className="console-row">
                          <span>{new Date(message.at).toLocaleTimeString()}</span>
                          <span>Ch {message.channel}</span>
                          <span>ID {message.sourceId}</span>
                          <span>{message.state === "on-air" ? "ON AIR" : "OFF AIR"}</span>
                          <span>{message.kind}</span>
                          <span>{message.text}</span>
                        </div>
                      ))
                    )}
                  </section>
                )}
              </div>
            )}

            {activeTab === "operator" && (
              <OperatorSettingsPane value={settings.operator} onChange={(operator) => onChange({ ...settings, operator })} />
            )}
            {activeTab === "shortcuts" && (
              <div className="settings-pane">
                <div className="shortcut-grid">
                  {shortcutEntries.map(([key, label]) => (
                    <label key={key}>
                      <input
                        value={settings.shortcuts[key]}
                        onKeyDown={(event) => {
                          event.preventDefault();
                          const binding = event.code === "Backspace" || event.code === "Delete" ? "" : event.code;
                          if (binding && Object.entries(settings.shortcuts).some(([other, value]) => other !== key && value === binding))
                            return;
                          onChange({
                            ...settings,
                            shortcuts: {
                              ...settings.shortcuts,
                              [key]: binding
                            }
                          });
                        }}
                        onChange={(event) =>
                          onChange({
                            ...settings,
                            shortcuts: {
                              ...settings.shortcuts,
                              [key]: event.target.value
                            }
                          })
                        }
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {activeTab === "interface" && (
              <div className="settings-pane">
                <div className="settings-subhead">Interface</div>
                <button className="text-button" onClick={onShowEditor}>
                  Show Editor
                </button>
                <p className="helper-text">
                  Preview changes live. Appearance changes save automatically. Restore factory defaults from the editor.
                </p>
              </div>
            )}
            {activeTab === "logging" && (
              <div className="settings-pane">
                <div className="settings-grid">
                  <div className="settings-wide">
                    {(
                      [
                        ["loggingLevel", "Application"],
                        ["ampLoggingLevel", "AMP / OGP"],
                        ["mosLoggingLevel", "MOS"]
                      ] as const
                    ).map(([key, label]) => (
                      <div key={key}>
                        <div className="settings-subhead">{label}</div>
                        <div className="segmented-control logging-level-control">
                          {(["off", "normal", "debug"] as const).map((level) => (
                            <button
                              key={level}
                              className={classNames(settings[key] === level && "selected")}
                              onClick={() => onChange({ ...settings, [key]: level })}
                            >
                              {level[0].toUpperCase() + level.slice(1)}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                    <p className="helper-text">MOS Debug records complete XML. Each selector takes effect when settings are saved.</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="modal-actions">
          <button className="text-button" onClick={() => void window.tria.openLogsFolder()}>
            <ListRestart size={15} />
            Logs
          </button>
          <button className="text-button primary" onClick={onSave}>
            Save
          </button>
        </div>
        {mosDebugOpen && (
          <div className="debug-modal-backdrop" onClick={() => setMosDebugOpen(false)}>
            <section className="debug-modal" aria-label="MOS console" onClick={(event) => event.stopPropagation()}>
              <div className="debug-modal-head">
                <h3>MOS Console</h3>
                <div className="debug-actions">
                  <div className="debug-filter-group" aria-label="MOS direction filter">
                    {(["all", "rx", "tx"] as const).map((direction) => (
                      <button
                        key={direction}
                        className={classNames(mosDebugDirection === direction && "selected")}
                        onClick={() => setMosDebugDirection(direction)}
                      >
                        {direction.toUpperCase()}
                      </button>
                    ))}
                  </div>
                  <label className="debug-filter-check">
                    <input
                      type="checkbox"
                      checked={mosDebugHideHeartbeats}
                      onChange={(event) => setMosDebugHideHeartbeats(event.target.checked)}
                    />
                    Hide heartbeats
                  </label>
                  <button className="text-button" onClick={() => void window.tria.requestMosRundowns()}>
                    Request roListAll
                  </button>
                  <button className="icon-button" title="Close" onClick={() => setMosDebugOpen(false)}>
                    <X size={17} />
                  </button>
                </div>
              </div>
              <div className="debug-console">
                {filteredMosDebugLog.length === 0 ? (
                  <div className="debug-empty">No MOS traffic captured</div>
                ) : (
                  filteredMosDebugLog
                    .slice()
                    .reverse()
                    .map((entry) => (
                      <article key={entry.id} className={classNames("debug-entry", entry.direction.toLowerCase())}>
                        <div className="debug-entry-head">
                          <span>{new Date(entry.at).toLocaleTimeString()}</span>
                          <span>{entry.direction}</span>
                          <span>{entry.endpoint}</span>
                          <span>{entry.messageType}</span>
                          {entry.messageID && <span>msg {entry.messageID}</span>}
                          {entry.roID && <span>ro {entry.roID}</span>}
                        </div>
                        <pre>{entry.rawXml}</pre>
                      </article>
                    ))
                )}
              </div>
            </section>
          </div>
        )}
      </section>
    </div>
  );
}
