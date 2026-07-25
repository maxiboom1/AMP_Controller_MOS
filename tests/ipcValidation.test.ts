import { describe, expect, it } from "vitest";
import { sanitizePersistedState, sanitizeSettings } from "../src/main/ipcValidation.js";
import { defaultSettings, sanitizeNewsroomOperatorState } from "../src/main/storage.js";

describe("IPC validation", () => {
  it("sanitizes the newsroom mapping mode with legacy as the safe fallback", () => {
    expect(sanitizeSettings({ newsroomMappingMode: "mos-objects" }).newsroomMappingMode).toBe("mos-objects");
    expect(sanitizeSettings({ newsroomMappingMode: "invalid" }).newsroomMappingMode).toBe("legacy-fields");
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
      loggingLevel: "normal"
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

  it("sanitizes persisted newsroom operator preferences", () => {
    expect(
      sanitizeNewsroomOperatorState({
        " 12 ": {
          " story ": { loop: true, operatorChannel: "B" },
          invalidChannel: { loop: false, operatorChannel: "Z" },
          empty: { loop: false, operatorChannel: null }
        },
        broken: "not-an-object"
      })
    ).toEqual({
      "12": {
        story: { loop: true, operatorChannel: "B" }
      }
    });
  });
});
