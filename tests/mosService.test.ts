import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MosService } from "../src/main/mos/mosService.js";
import { parseMosXml } from "../src/main/mos/mosXml.js";
import type { AppSettings } from "../src/shared/types.js";

const settings: AppSettings = {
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

function directStoryXml(storyID: string, clipName: string): string {
  return `<roStorySend><roID>9562509</roID><storyID>${storyID}</storyID><storySlug>${storyID}</storySlug><storyNum></storyNum><storyBody/><mosExternalMetadata><mosScope>story</mosScope><mosSchema>octopus://STORY/EXTRA</mosSchema><mosPayload><octext_payloadStoryExtra><cols><col18 name="VTR ID">${clipName}</col18></cols></octext_payloadStoryExtra></mosPayload></mosExternalMetadata></roStorySend>`;
}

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
});

describe("MosService story VTR status queue", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("sends one roReqStoryAction at a time and de-duplicates after ACK", () => {
    const service = new MosService(settings, { write: vi.fn(async () => undefined) });
    const sentXml: string[] = [];
    const internals = service as unknown as {
      sendOnRundownSocket: (rawXml: string) => { endpointName: "rundownClient"; sent: boolean };
      handleStoryStatusAck: (messageID: string, accepted?: boolean, detail?: string) => void;
    };
    internals.sendOnRundownSocket = (rawXml: string) => {
      sentXml.push(rawXml);
      return { endpointName: "rundownClient", sent: true };
    };

    const state = service.snapshot();
    state.selectedRundownId = "9562509";
    (service as unknown as { status: typeof state }).status = state;

    const result = service.syncStoryStatus(
      {
        storyID: "10025670",
        storySlug: "333",
        storyNum: "",
        mosClipName: "STALE_CLIP",
        rawStorySendXml: directStoryXml("10025670", "STALE_CLIP"),
        raw: {
          storyID: "10025670",
          storySlug: "333",
          storyBody: "",
          mosExternalMetadata: {
            mosPayload: {
              octext_payloadStoryExtra: {
                cols: {
                  col18: "STALE_CLIP"
                }
              }
            }
          }
        }
      },
      "READY"
    );
    const parsed = parseMosXml(sentXml[0]) as {
      mos: {
        messageID: number;
        roReqStoryAction: {
          roStorySend: { mosExternalMetadata: { mosPayload: { octext_payloadStoryExtra: { cols: Record<string, unknown> } } } };
        };
      };
    };

    expect(result.queued).toBe(true);
    expect(parsed.mos.roReqStoryAction).toBeTruthy();
    expect(parsed.mos.roReqStoryAction.roStorySend.mosExternalMetadata.mosPayload.octext_payloadStoryExtra.cols).toMatchObject({
      col18: { "#text": "STALE_CLIP" }
    });
    expect(service.snapshot().debugLog.at(-1)).toMatchObject({
      direction: "TX",
      messageType: "roReqStoryAction",
      roID: "9562509"
    });

    internals.handleStoryStatusAck(String(parsed.mos.messageID));
    service.syncStoryStatus(
      {
        storyID: "10025670",
        storySlug: "333",
        storyNum: "",
        mosClipName: "STALE_CLIP",
        rawStorySendXml: directStoryXml("10025670", "STALE_CLIP"),
        raw: {}
      },
      "READY"
    );

    expect(sentXml).toHaveLength(1);
    expect(service.snapshot().lastRundownError).toBe("");
  });

  it("times out a status update without blocking later updates", () => {
    const service = new MosService(settings, { write: vi.fn(async () => undefined) });
    const sentXml: string[] = [];
    const internals = service as unknown as {
      sendOnRundownSocket: (rawXml: string) => { endpointName: "rundownClient"; sent: boolean };
    };
    internals.sendOnRundownSocket = (rawXml: string) => {
      sentXml.push(rawXml);
      return { endpointName: "rundownClient", sent: true };
    };

    const state = service.snapshot();
    state.selectedRundownId = "9562509";
    (service as unknown as { status: typeof state }).status = state;

    service.syncStoryStatus(
      {
        storyID: "a",
        storySlug: "A",
        storyNum: "",
        rawStorySendXml: directStoryXml("a", "A"),
        raw: { storyID: "a", storySlug: "A", storyBody: "" }
      },
      "READY"
    );
    service.syncStoryStatus(
      {
        storyID: "b",
        storySlug: "B",
        storyNum: "",
        rawStorySendXml: directStoryXml("b", "B"),
        raw: { storyID: "b", storySlug: "B", storyBody: "" }
      },
      "NOT_READY"
    );

    expect(sentXml).toHaveLength(1);
    vi.advanceTimersByTime(5000);

    expect(sentXml).toHaveLength(2);
    expect(service.snapshot().lastRundownError).toContain("VTR status update timed out: A");
  });

  it("does not send status updates from rundown-list metadata before direct roStorySend", () => {
    const service = new MosService(settings, { write: vi.fn(async () => undefined) });
    const sentXml: string[] = [];
    const internals = service as unknown as {
      sendOnRundownSocket: (rawXml: string) => { endpointName: "rundownClient"; sent: boolean };
    };
    internals.sendOnRundownSocket = (rawXml: string) => {
      sentXml.push(rawXml);
      return { endpointName: "rundownClient", sent: true };
    };

    const state = service.snapshot();
    state.selectedRundownId = "9562509";
    (service as unknown as { status: typeof state }).status = state;

    service.syncStoryStatus(
      {
        storyID: "10025670",
        storySlug: "333",
        storyNum: "",
        mosClipName: "CLIP_ONE",
        raw: {
          storyID: "10025670",
          storySlug: "333",
          mosExternalMetadata: {
            mosPayload: {
              octext_payloadStoryExtra: {
                cols: {
                  col18: "CLIP_ONE"
                }
              }
            }
          }
        }
      },
      "READY"
    );

    expect(sentXml).toHaveLength(0);
  });

  it("treats NACK as rejection and suppresses an immediate retry", () => {
    const service = new MosService(settings, { write: vi.fn(async () => undefined) });
    const sentXml: string[] = [];
    const internals = service as unknown as {
      sendOnRundownSocket: (rawXml: string) => { endpointName: "rundownClient"; sent: boolean };
      handleStoryStatusAck: (messageID: string, accepted?: boolean, detail?: string) => void;
    };
    internals.sendOnRundownSocket = (rawXml: string) => {
      sentXml.push(rawXml);
      return { endpointName: "rundownClient", sent: true };
    };

    const state = service.snapshot();
    state.selectedRundownId = "9562509";
    (service as unknown as { status: typeof state }).status = state;
    const story = {
      storyID: "10025669",
      storySlug: "TEST_MOS",
      storyNum: "",
      mosClipName: "VTR_09SHAY",
      rawStorySendXml: directStoryXml("10025669", "VTR_09SHAY"),
      raw: {}
    };

    service.syncStoryStatus(story, "READY");
    const messageID = String((parseMosXml(sentXml[0]) as { mos: { messageID: number } }).mos.messageID);
    internals.handleStoryStatusAck(messageID, false, "NACK");
    service.syncStoryStatus(story, "READY");

    expect(sentXml).toHaveLength(1);
    expect(service.snapshot().lastRundownError).toContain("rejected by Octopus: TEST_MOS (NACK)");

    service.syncStoryStatus(
      {
        ...story,
        rawStorySendXml: directStoryXml("10025669", "VTR_09SHAY_CHANGED")
      },
      "READY"
    );

    expect(sentXml).toHaveLength(2);
  });
});
