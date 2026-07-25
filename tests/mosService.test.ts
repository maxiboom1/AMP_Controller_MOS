import { describe, expect, it, vi } from "vitest";
import { MosService } from "../src/main/mos/mosService.js";
import { parseMosXml } from "../src/main/mos/mosXml.js";
import type { AppSettings } from "../src/shared/types.js";

const settings: AppSettings = {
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
  shortcuts: {
    play: "Space",
    cue: "Enter",
    loop: "KeyL",
    assignA: "Digit1",
    assignB: "Digit2",
    assignC: "Digit3",
    assignD: "Digit4"
  },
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
  }
};

describe("MosService offline rundown cache", () => {
  it("restores an offline rundown from cached stories instead of requesting it", () => {
    const service = new MosService(settings, { write: vi.fn(async () => undefined) });
    const internals = service as unknown as {
      applyRundownPayload: (messageType: string, parsed: unknown) => void;
    };

    internals.applyRundownPayload(
      "roList",
      parseMosXml(
        "<mos><roList><roID>12</roID><roSlug>Offline</roSlug><story><storyID>a</storyID><storySlug>A</storySlug></story></roList></mos>"
      )
    );
    internals.applyRundownPayload("roDelete", parseMosXml("<mos><roDelete><roID>12</roID></roDelete></mos>"));
    internals.applyRundownPayload(
      "roList",
      parseMosXml(
        "<mos><roList><roID>13</roID><roSlug>Online</roSlug><story><storyID>b</storyID><storySlug>B</storySlug></story></roList></mos>"
      )
    );

    expect(service.snapshot()).toMatchObject({
      selectedRundownId: "13",
      rundownStories: [{ storyID: "b", storySlug: "B" }]
    });

    expect(service.loadRundown("12")).toBe(true);

    expect(service.snapshot()).toMatchObject({
      selectedRundownId: "12",
      selectedRundownSlug: "Offline",
      rundownStories: [{ storyID: "a", storySlug: "A" }],
      loadingRundownId: "",
      lastRundownError: ""
    });
    expect(service.snapshot().debugLog.some((entry) => entry.messageType === "roReq" && entry.roID === "12")).toBe(false);
  });

  it("applies the real Octopus renumber sequence without another roReq", () => {
    const service = new MosService(settings, { write: vi.fn(async () => undefined) });
    const internals = service as unknown as {
      applyRundownPayload: (messageType: string, parsed: unknown) => void;
    };

    internals.applyRundownPayload(
      "roList",
      parseMosXml(`
        <mos><roList><roID>12890262</roID><roSlug>Evening</roSlug>
          <story><storyID>one</storyID><storySlug>One</storySlug><storyNum>1</storyNum></story>
          <story><storyID>16404969</storyID><storySlug>Opening Jingle</storySlug><storyNum>3</storyNum></story>
          <story><storyID>16404970</storyID><storySlug>Headlines</storySlug><storyNum>2</storyNum></story>
        </roList></mos>
      `)
    );
    expect(service.snapshot().rundownStories.map((story) => story.storyNum)).toEqual(["1", "3", "2"]);

    internals.applyRundownPayload(
      "roReplace",
      parseMosXml(`
        <mos><roReplace><roID>12890262</roID><roSlug>Evening</roSlug>
          <story><storyID>one</storyID><storySlug>One</storySlug><storyNum>1</storyNum></story>
          <story><storyID>16404969</storyID><storySlug>Opening Jingle</storySlug><storyNum>2</storyNum></story>
          <story><storyID>16404970</storyID><storySlug>Headlines</storySlug><storyNum>3</storyNum></story>
        </roReplace></mos>
      `)
    );
    internals.applyRundownPayload(
      "roStorySend",
      parseMosXml(
        "<mos><roStorySend><roID>12890262</roID><storyID>16404969</storyID><storySlug>Opening Jingle</storySlug><storyNum>2</storyNum></roStorySend></mos>"
      )
    );

    expect(service.snapshot().selectedRundownId).toBe("12890262");
    expect(service.snapshot().rundownStories.map((story) => story.storyNum)).toEqual(["1", "2", "3"]);
    expect(service.snapshot().rundownStories[1].raw).not.toHaveProperty("roID");
  });

  it("updates a non-selected rundown cache from roReplace and direct story sends", () => {
    const service = new MosService(settings, { write: vi.fn(async () => undefined) });
    const internals = service as unknown as {
      applyRundownPayload: (messageType: string, parsed: unknown) => void;
    };

    internals.applyRundownPayload(
      "roList",
      parseMosXml("<mos><roList><roID>A</roID><roSlug>Active</roSlug><story><storyID>a</storyID></story></roList></mos>")
    );
    internals.applyRundownPayload(
      "roReplace",
      parseMosXml(
        "<mos><roReplace><roID>B</roID><roSlug>Other</roSlug><story><storyID>b</storyID><storySlug>Before</storySlug><storyNum>4</storyNum></story></roReplace></mos>"
      )
    );
    internals.applyRundownPayload(
      "roStorySend",
      parseMosXml(
        "<mos><roStorySend><roID>B</roID><storyID>b</storyID><storySlug>After</storySlug><storyNum>5</storyNum></roStorySend></mos>"
      )
    );

    expect(service.snapshot().selectedRundownId).toBe("A");
    internals.applyRundownPayload("roDelete", parseMosXml("<mos><roDelete><roID>B</roID></roDelete></mos>"));
    expect(service.loadRundown("B")).toBe(true);
    expect(service.snapshot().rundownStories).toMatchObject([{ storyID: "b", storySlug: "After", storyNum: "5" }]);
  });
});
