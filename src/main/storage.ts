import Store from "electron-store";
import type { AppSettings, PersistedState } from "../shared/types.js";

export const defaultSettings: AppSettings = {
  triaIp: "192.168.10.42",
  port: 3811,
  workingFolder: "IMPORTS",
  showSkippedStories: false,
  transportPollMs: 500,
  frameRate: 25,
  shortClipThresholdSeconds: 10,
  tallyEnabled: true,
  tallyPort: 8900,
  tallyChannelIds: {
    A: 6,
    B: 7,
    C: 8,
    D: 9
  },
  onAirGuardEnabled: true,
  loggingLevel: "normal",
  mos: {
    enabled: true,
    mosID: "ABSMOS",
    ncsID: "OCTOPUS",
    octopusIp: "192.168.10.13",
    localHost: "192.168.10.154",
    mediaPort: 10640,
    rundownPort: 10641,
    reconnectMs: 5000,
    replyToHeartbeats: true
  },
  shortcuts: {
    play: "Space",
    cue: "Enter",
    loop: "KeyL",
    assignA: "Digit1",
    assignB: "Digit2",
    assignC: "Digit3",
    assignD: "Digit4"
  }
};

export const defaultState: PersistedState = {
  playlist: [],
  selectedItemId: null,
  selectedFolder: ""
};

interface StoreShape {
  settings: AppSettings;
  state: PersistedState;
  newsroomOperatorState?: unknown;
  retiredOctopusWorkflow?: RetiredOctopusRecord[];
}

interface RetiredOctopusRecord {
  archivedAt: string;
  settings?: Record<string, unknown>;
  newsroomOperatorState?: unknown;
}

export class AppStorage {
  private lastStateText = "";
  private pendingState: PersistedState | null = null;
  private stateTimer: NodeJS.Timeout | null = null;
  private store = new Store<StoreShape>({
    name: "tria-controller",
    defaults: {
      settings: defaultSettings,
      state: defaultState
    }
  });

  constructor() {
    const stored = this.store.get("settings") as unknown as Record<string, unknown>;
    const hasEmptyFilter = Object.prototype.hasOwnProperty.call(stored, "showEmptyStories");
    const hasOperatorState = this.store.has("newsroomOperatorState");
    if (!hasEmptyFilter && !hasOperatorState) return;

    const record: RetiredOctopusRecord = {
      archivedAt: new Date().toISOString(),
      ...(hasEmptyFilter ? { settings: { showEmptyStories: stored.showEmptyStories } } : {}),
      ...(hasOperatorState ? { newsroomOperatorState: this.store.get("newsroomOperatorState") } : {})
    };
    // Persist the original retired fields before removing anything. Failure leaves them active on disk.
    const previous = this.store.get("retiredOctopusWorkflow");
    this.store.set("retiredOctopusWorkflow", [...(Array.isArray(previous) ? previous : []), record]);
    if (hasEmptyFilter) {
      const next = { ...stored };
      delete next.showEmptyStories;
      this.store.set("settings", next as unknown as AppSettings);
    }
    if (hasOperatorState) this.store.delete("newsroomOperatorState");
  }

  getSettings(): AppSettings {
    const storedSettings = currentSettings(this.store.get("settings"));
    const storedTallyIds = storedSettings.tallyChannelIds;
    const tallyChannelIds =
      storedTallyIds?.A === 1 && storedTallyIds.B === 2 && storedTallyIds.C === 3 && storedTallyIds.D === 4
        ? defaultSettings.tallyChannelIds
        : {
            ...defaultSettings.tallyChannelIds,
            ...storedTallyIds
          };

    return {
      ...defaultSettings,
      ...storedSettings,
      shortcuts: {
        ...defaultSettings.shortcuts,
        ...storedSettings.shortcuts
      },
      mos: {
        ...defaultSettings.mos,
        ...storedSettings.mos,
        enabled: true
      },
      tallyChannelIds
    };
  }

  saveSettings(settings: AppSettings): AppSettings {
    settings = currentSettings(settings);
    const tallyPort = Number(settings.tallyPort);
    const mediaPort = Number(settings.mos?.mediaPort);
    const rundownPort = Number(settings.mos?.rundownPort);
    const reconnectMs = Number(settings.mos?.reconnectMs);
    const next: AppSettings = {
      ...defaultSettings,
      ...settings,
      port: Number(settings.port) || defaultSettings.port,
      showSkippedStories: settings.showSkippedStories === true,
      transportPollMs: Math.max(250, Number(settings.transportPollMs) || defaultSettings.transportPollMs),
      frameRate: Math.max(1, Number(settings.frameRate) || defaultSettings.frameRate),
      shortClipThresholdSeconds: Math.max(0, Number(settings.shortClipThresholdSeconds) || 0),
      tallyEnabled: settings.tallyEnabled !== false,
      tallyPort: tallyPort > 0 ? tallyPort : defaultSettings.tallyPort,
      onAirGuardEnabled: settings.onAirGuardEnabled !== false,
      loggingLevel: settings.loggingLevel === "debug" ? "debug" : "normal",
      shortcuts: {
        ...defaultSettings.shortcuts,
        ...settings.shortcuts
      },
      mos: {
        ...defaultSettings.mos,
        ...settings.mos,
        enabled: true,
        mosID: settings.mos?.mosID?.trim() || defaultSettings.mos.mosID,
        ncsID: settings.mos?.ncsID?.trim() || defaultSettings.mos.ncsID,
        octopusIp: settings.mos?.octopusIp?.trim() || defaultSettings.mos.octopusIp,
        localHost: settings.mos?.localHost?.trim() || defaultSettings.mos.localHost,
        mediaPort: mediaPort > 0 ? mediaPort : defaultSettings.mos.mediaPort,
        rundownPort: rundownPort > 0 ? rundownPort : defaultSettings.mos.rundownPort,
        reconnectMs: Math.max(1000, reconnectMs || defaultSettings.mos.reconnectMs),
        replyToHeartbeats: settings.mos?.replyToHeartbeats !== false
      },
      tallyChannelIds: {
        A: Math.max(0, Number(settings.tallyChannelIds?.A) || defaultSettings.tallyChannelIds.A),
        B: Math.max(0, Number(settings.tallyChannelIds?.B) || defaultSettings.tallyChannelIds.B),
        C: Math.max(0, Number(settings.tallyChannelIds?.C) || defaultSettings.tallyChannelIds.C),
        D: Math.max(0, Number(settings.tallyChannelIds?.D) || defaultSettings.tallyChannelIds.D)
      }
    };
    this.store.set("settings", next);
    return next;
  }

  getState(): PersistedState {
    if (this.pendingState) return this.pendingState;
    return {
      ...defaultState,
      ...this.store.get("state")
    };
  }

  saveState(state: PersistedState): PersistedState {
    const text = JSON.stringify(state);
    if (text !== this.lastStateText) {
      this.pendingState = state;
      if (this.stateTimer) clearTimeout(this.stateTimer);
      this.stateTimer = setTimeout(() => this.flush(), 150);
      this.lastStateText = text;
    }
    return state;
  }

  flush(): void {
    if (this.stateTimer) clearTimeout(this.stateTimer);
    this.stateTimer = null;
    if (this.pendingState) {
      this.store.set("state", this.pendingState);
      this.pendingState = null;
    }
  }
}

/** Only supported settings cross the storage boundary; retired polling values are ignored. */
function currentSettings(settings: AppSettings): AppSettings {
  return Object.fromEntries(
    Object.keys(defaultSettings)
      .filter((key) => key in settings)
      .map((key) => [key, settings[key as keyof AppSettings]])
  ) as unknown as AppSettings;
}
