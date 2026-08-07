import { describe, expect, it } from "vitest";
import { sanitizePersistedState, sanitizeSettings } from "../src/main/ipcValidation.js";
import {
  defaultSettings,
  migrateLegacyObjectItemState,
  migrateMosItemRuntimeIDs,
  sanitizeMosItemState,
  sanitizeMosMediaState
} from "../src/main/storage.js";

describe("IPC validation", () => {
  it("strips obsolete newsroom settings", () => {
    const sanitized = sanitizeSettings({ newsroomMappingMode: "legacy-fields", showEmptyStories: true });
    expect(sanitized).not.toHaveProperty("newsroomMappingMode");
    expect(sanitized).not.toHaveProperty("showEmptyStories");
  });

  it("sanitizes malformed settings without trusting renderer input", () => {
    expect(
      sanitizeSettings({
        triaIp: "  ",
        port: "3812",
        workingFolder: " IMPORTS ",
        showSkippedStories: true,
        transportPollMs: "750",
        shortClipThresholdSeconds: "12",
        tallyEnabled: false,
        tallyPort: "9000",
        tallyChannelIds: {
          A: "10",
          B: -1,
          C: "nope"
        },
        onAirGuardEnabled: false,
        loggingLevel: "debug",
        mos: {
          enabled: true,
          mosID: " NEWSMOS ",
          ncsID: " OCTO ",
          octopusIp: " 192.168.10.13 ",
          localHost: " 192.168.10.154 ",
          mediaPort: "10640",
          rundownPort: "10641",
          reconnectMs: "2500",
          replyToHeartbeats: false
        },
        shortcuts: {
          play: "",
          cue: "NumpadEnter"
        }
      })
    ).toMatchObject({
      triaIp: defaultSettings.triaIp,
      port: 3812,
      workingFolder: "IMPORTS",
      showSkippedStories: true,
      transportPollMs: 750,
      shortClipThresholdSeconds: 12,
      tallyEnabled: false,
      tallyPort: 9000,
      tallyChannelIds: {
        A: 10,
        B: 0,
        C: defaultSettings.tallyChannelIds.C,
        D: defaultSettings.tallyChannelIds.D
      },
      onAirGuardEnabled: false,
      loggingLevel: "debug",
      ampLoggingLevel: "debug",
      mosLoggingLevel: "debug",
      mos: {
        enabled: true,
        mosID: "NEWSMOS",
        ncsID: "OCTO",
        octopusIp: "192.168.10.13",
        localHost: "192.168.10.154",
        mediaPort: 10640,
        rundownPort: 10641,
        reconnectMs: 2500,
        replyToHeartbeats: false
      },
      shortcuts: {
        play: defaultSettings.shortcuts.play,
        cue: "NumpadEnter"
      }
    });
  });

  it("clamps short clip threshold to zero or higher", () => {
    expect(sanitizeSettings({ shortClipThresholdSeconds: -5, tallyPort: -12, loggingLevel: "verbose" })).toMatchObject({
      shortClipThresholdSeconds: 0,
      tallyPort: defaultSettings.tallyPort,
      tallyEnabled: true,
      onAirGuardEnabled: true,
      showSkippedStories: false,
      loggingLevel: "normal",
      ampLoggingLevel: "normal",
      mosLoggingLevel: "normal"
    });
  });

  it("sanitizes independent AMP and MOS logging levels", () => {
    expect(
      sanitizeSettings({
        loggingLevel: "off",
        ampLoggingLevel: "off",
        mosLoggingLevel: "debug"
      })
    ).toMatchObject({
      loggingLevel: "off",
      ampLoggingLevel: "off",
      mosLoggingLevel: "debug"
    });
  });

  it("merges MOS defaults and rejects invalid MOS port values", () => {
    expect(
      sanitizeSettings({
        mos: {
          enabled: false,
          mosID: "",
          mediaPort: 0,
          rundownPort: -1,
          reconnectMs: 200,
          replyToHeartbeats: undefined
        }
      })
    ).toMatchObject({
      mos: {
        enabled: true,
        mosID: defaultSettings.mos.mosID,
        ncsID: defaultSettings.mos.ncsID,
        octopusIp: defaultSettings.mos.octopusIp,
        localHost: defaultSettings.mos.localHost,
        mediaPort: defaultSettings.mos.mediaPort,
        rundownPort: defaultSettings.mos.rundownPort,
        reconnectMs: 1000,
        replyToHeartbeats: true
      }
    });
  });

  it("drops malformed playlist items and invalid channel IDs", () => {
    expect(
      sanitizePersistedState({
        selectedItemId: "kept",
        selectedFolder: " IMPORTS ",
        playlist: [
          { id: "kept", clipName: "TEST", assignedChannel: "Z", state: "playing" },
          { id: "", clipName: "NOPE" }
        ]
      })
    ).toMatchObject({
      selectedItemId: "kept",
      selectedFolder: "IMPORTS",
      playlist: [
        {
          id: "kept",
          clipName: "TEST",
          commandId: "TEST",
          duration: undefined,
          assignedChannel: null,
          state: "playing"
        }
      ]
    });
  });

  it("preserves boundary spaces in Tria command IDs", () => {
    expect(
      sanitizePersistedState({
        selectedItemId: "clip",
        selectedFolder: "IMPORTS",
        playlist: [
          {
            id: "clip",
            clipName: "Logo to Green_V2",
            commandId: " Logo to Green_V2 ",
            assignedChannel: "A",
            state: "idle"
          }
        ]
      }).playlist[0].commandId
    ).toBe(" Logo to Green_V2 ");
  });

  it("keeps only object item preferences in the new store", () => {
    expect(
      sanitizeMosItemState({
        " 12 ": {
          ' mos-object:["s","i","o"] ': { loop: true, assignedChannel: "B" },
          story: { loop: true, assignedChannel: "A" },
          'mos-object:["bad"]': { loop: false, assignedChannel: "Z" },
          'mos-object:["empty"]': { loop: false, assignedChannel: null }
        },
        broken: "not-an-object"
      })
    ).toEqual({
      "12": {
        'mos-object:["s","i","o"]': { loop: true, assignedChannel: "B" }
      }
    });
  });

  it("migrates only 3.0.0 object preferences and renames operatorChannel", () => {
    expect(
      migrateLegacyObjectItemState({
        "12": {
          'mos-object:["s","i","o"]': { loop: true, operatorChannel: "C" },
          legacyStory: { loop: true, operatorChannel: "A" }
        }
      })
    ).toEqual({
      "12": {
        'mos-object:["s","i","o"]': { loop: true, assignedChannel: "C" }
      }
    });
  });

  it("adds roID to 3.0.1 item identities without changing current identities", () => {
    expect(
      migrateMosItemRuntimeIDs({
        "12": {
          'mos-object:["s","i","o"]': { loop: true, assignedChannel: "A" },
          'mos-object:["12","s2","i2","o2"]': { loop: false, assignedChannel: "B" }
        }
      })
    ).toEqual({
      "12": {
        'mos-object:["12","s","i","o"]': { loop: true, assignedChannel: "A" },
        'mos-object:["12","s2","i2","o2"]': { loop: false, assignedChannel: "B" }
      }
    });
  });

  it("sanitizes the versioned media envelope and drops malformed receipts", () => {
    const at = "2026-08-07T00:00:00.000Z";
    expect(
      sanitizeMosMediaState({
        schemaVersion: 999,
        objects: {
          object: {
            objID: "ABSMOS-object",
            objSlug: "CLIP",
            objType: "VIDEO",
            objTB: 50,
            objRev: 2,
            objDur: 250,
            objAir: "READY",
            status: "UPDATED",
            createdBy: "octopus",
            created: at,
            changedBy: "octopus",
            changed: at,
            deleted: false
          }
        },
        receipts: {
          kept: {
            requestKey: "kept",
            payloadHash: "hash",
            action: "DELETE",
            accepted: true,
            description: "deleted",
            objID: "ABSMOS-object",
            createdAt: at,
            expiresAt: "2026-09-06T00:00:00.000Z"
          },
          dropped: { requestKey: "dropped" }
        }
      })
    ).toMatchObject({
      schemaVersion: 2,
      objects: { "ABSMOS-object": { objID: "ABSMOS-object", objAir: "READY", objDur: 250 } },
      receipts: { kept: { action: "DELETE", accepted: true, objID: "ABSMOS-object" } }
    });
  });
});
