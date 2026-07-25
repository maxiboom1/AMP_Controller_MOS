import Store from "electron-store";
import type { AppSettings, MosObjectCatalog, NewsroomOperatorState, PersistedState } from "../shared/types.js";
import { isChannelId } from "../shared/channels.js";

export const defaultSettings: AppSettings = {
  triaIp: "192.168.10.42",
  port: 3811,
  workingFolder: "IMPORTS",
  showEmptyStories: false,
  showSkippedStories: false,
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
  newsroomMappingMode: "legacy-fields",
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
  newsroomOperatorState: NewsroomOperatorState;
  mosObjectCatalog: MosObjectCatalog;
}

export class AppStorage {
  private store = new Store<StoreShape>({
    name: "tria-controller",
    defaults: {
      settings: defaultSettings,
      state: defaultState,
      newsroomOperatorState: {},
      mosObjectCatalog: {}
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
      showSkippedStories: settings.showSkippedStories === true,
      idChangePollMs: Math.max(1000, Number(settings.idChangePollMs) || defaultSettings.idChangePollMs),
      inventoryFullRefreshMs: Math.max(5000, Number(settings.inventoryFullRefreshMs) || defaultSettings.inventoryFullRefreshMs),
      transportPollMs: Math.max(250, Number(settings.transportPollMs) || defaultSettings.transportPollMs),
      frameRate: Math.max(1, Number(settings.frameRate) || defaultSettings.frameRate),
      shortClipThresholdSeconds: Math.max(0, Number(settings.shortClipThresholdSeconds) || 0),
      tallyEnabled: settings.tallyEnabled !== false,
      tallyPort: tallyPort > 0 ? tallyPort : defaultSettings.tallyPort,
      onAirGuardEnabled: settings.onAirGuardEnabled !== false,
      loggingLevel: settings.loggingLevel === "debug" ? "debug" : "normal",
      newsroomMappingMode: settings.newsroomMappingMode === "mos-objects" ? "mos-objects" : "legacy-fields",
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

  getNewsroomOperatorState(): NewsroomOperatorState {
    return sanitizeNewsroomOperatorState(this.store.get("newsroomOperatorState"));
  }

  saveNewsroomOperatorState(state: NewsroomOperatorState): NewsroomOperatorState {
    const next = sanitizeNewsroomOperatorState(state);
    this.store.set("newsroomOperatorState", next);
    return next;
  }

  getMosObjectCatalog(): MosObjectCatalog {
    return sanitizeMosObjectCatalog(this.store.get("mosObjectCatalog"));
  }

  saveMosObjectCatalog(catalog: MosObjectCatalog): MosObjectCatalog {
    const next = sanitizeMosObjectCatalog(catalog);
    this.store.set("mosObjectCatalog", next);
    return next;
  }
}

export function sanitizeMosObjectCatalog(value: unknown): MosObjectCatalog {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  const catalog: MosObjectCatalog = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      continue;
    }
    const object = raw as Partial<MosObjectCatalog[string]>;
    const objID = String(object.objID ?? key).trim();
    const objSlug = String(object.objSlug ?? "").trim();
    if (!objID || !objSlug) {
      continue;
    }
    const created = String(object.created ?? new Date(0).toISOString());
    const changed = String(object.changed ?? created);
    catalog[objID] = {
      objID,
      objSlug,
      objType: "VIDEO",
      objTB: Math.max(1, Number(object.objTB) || 50),
      objRev: Math.max(1, Number(object.objRev) || 1),
      objDur: Math.max(0, Math.round(Number(object.objDur) || 0)),
      objAir: object.objAir === "READY" ? "READY" : "NOTREADY",
      status: object.status === "DELETED" ? "DELETED" : object.status === "NEW" ? "NEW" : "UPDATED",
      createdBy: String(object.createdBy ?? ""),
      created,
      changedBy: String(object.changedBy ?? object.createdBy ?? ""),
      changed,
      deleted: object.deleted === true
    };
  }
  return catalog;
}

export function sanitizeNewsroomOperatorState(value: unknown): NewsroomOperatorState {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  const next: NewsroomOperatorState = {};
  for (const [rawRoID, rawStories] of Object.entries(value)) {
    const roID = rawRoID.trim();
    if (!roID || !rawStories || typeof rawStories !== "object" || Array.isArray(rawStories)) {
      continue;
    }

    const stories: NewsroomOperatorState[string] = {};
    for (const [rawStoryID, rawPreference] of Object.entries(rawStories)) {
      const storyID = rawStoryID.trim();
      if (!storyID || !rawPreference || typeof rawPreference !== "object" || Array.isArray(rawPreference)) {
        continue;
      }

      const preference = rawPreference as { loop?: unknown; operatorChannel?: unknown };
      const loop = preference.loop === true;
      const operatorChannel = isChannelId(preference.operatorChannel) ? preference.operatorChannel : null;
      if (loop || operatorChannel) {
        stories[storyID] = { loop, operatorChannel };
      }
    }

    if (Object.keys(stories).length > 0) {
      next[roID] = stories;
    }
  }
  return next;
}
