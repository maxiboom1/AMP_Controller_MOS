import Store from "electron-store";
import type { AppSettings, PersistedState } from "../shared/types.js";

export const defaultSettings: AppSettings = {
  triaIp: "192.168.10.42",
  port: 3811,
  workingFolder: "IMPORTS",
  showEmptyStories: false,
  idChangePollMs: 6000,
  inventoryFullRefreshMs: 30000,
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
}

export class AppStorage {
  private store = new Store<StoreShape>({
    name: "tria-controller",
    defaults: {
      settings: defaultSettings,
      state: defaultState
    }
  });

  getSettings(): AppSettings {
    const storedSettings = this.store.get("settings");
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
    const tallyPort = Number(settings.tallyPort);
    const mediaPort = Number(settings.mos?.mediaPort);
    const rundownPort = Number(settings.mos?.rundownPort);
    const reconnectMs = Number(settings.mos?.reconnectMs);
    const next: AppSettings = {
      ...defaultSettings,
      ...settings,
      port: Number(settings.port) || defaultSettings.port,
      showEmptyStories: settings.showEmptyStories === true,
      idChangePollMs: Math.max(1000, Number(settings.idChangePollMs) || defaultSettings.idChangePollMs),
      inventoryFullRefreshMs: Math.max(5000, Number(settings.inventoryFullRefreshMs) || defaultSettings.inventoryFullRefreshMs),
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
    return {
      ...defaultState,
      ...this.store.get("state")
    };
  }

  saveState(state: PersistedState): PersistedState {
    this.store.set("state", state);
    return state;
  }
}
