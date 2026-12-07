import { afterEach, describe, expect, it, vi } from "vitest";
import { MosService } from "../src/main/mos/mosService.js";
import type { MosEndpoint } from "../src/main/mos/mosEndpoint.js";
import type { MosAckQueue } from "../src/main/mos/mosAckQueue.js";
import { getMosMessageBody, parseMosXml } from "../src/main/mos/mosXml.js";
import type { AppSettings, InventoryClip, MosMediaState } from "../src/shared/types.js";

const settings: AppSettings = {
  triaIp: "127.0.0.1",
  port: 3811,
  workingFolder: "IMPORTS",
  showSkippedStories: false,
  transportPollMs: 500,
  frameRate: 25,
  shortClipThresholdSeconds: 10,
  tallyEnabled: false,
  tallyPort: 8900,
  tallyChannelIds: { A: 6, B: 7, C: 8, D: 9 },
  onAirGuardEnabled: true,
  loggingLevel: "normal",
  ampLoggingLevel: "normal",
  mosLoggingLevel: "normal",
  shortcuts: { play: "Space", cue: "Enter", loop: "KeyL", assignA: "Digit1", assignB: "Digit2", assignC: "Digit3", assignD: "Digit4" },
  mos: {
    enabled: true,
    mosID: "DEV",
    ncsID: "OCTOPUS",
    octopusIp: "127.0.0.1",
    localHost: "127.0.0.1",
    mediaPort: 10530,
    rundownPort: 10531,
    reconnectMs: 5000,
    replyToHeartbeats: true
  }
};
const services: MosService[] = [];
afterEach(() => services.splice(0).forEach((service) => service.shutdown()));

function clip(name: string, duration?: string): InventoryClip {
  return { id: name, name, folder: "IMPORTS", fullPath: name, commandId: name, online: true, duration };
}
function story(id: string, name = id, objID = id): string {
  return `<story><storyID>s-${id}</storyID><item><itemID>i-${id}</itemID><mosID>DEV</mosID><objID>${objID}</objID><itemSlug>${name}</itemSlug></item></story>`;
}
function fixture(initial: MosMediaState = { schemaVersion: 2, objects: {}, receipts: {} }) {
  let stored = initial;
  const logger = { write: vi.fn(async () => undefined) };
  const saves: MosMediaState[] = [];
  let failSave = (_state: MosMediaState) => false;
  const persistence = {
    load: () => stored,
    save: (next: MosMediaState) => {
      if (failSave(next)) throw new Error("disk full");
      saves.push(structuredClone(next));
      return (stored = next);
    }
  };
  const service = new MosService(settings, logger, persistence);
  services.push(service);
  const internal = service as unknown as {
    applyRundownPayload: (type: string, parsed: unknown) => void;
    applyMediaPayload: (type: string, id: string, parsed: unknown, source: MosEndpoint) => void;
    endpoints: Record<string, MosEndpoint>;
    mediaQueue: MosAckQueue;
    clearTransientError: () => void;
  };
  const receive = (type: string, body: string, attrs = "") =>
    internal.applyRundownPayload(type, parseMosXml(`<mos><${type}${attrs}>${body}</${type}></mos>`));
  const inventory = (clips: InventoryClip[], complete = true, loading = false) =>
    service.updateInventorySnapshot({ clips, complete, loading, frameRate: 25 });
  const acks: string[] = [];
  const source = {
    name: "mediaListener",
    role: "listener",
    send: (xml: string) => {
      acks.push(xml);
      return true;
    }
  } as unknown as MosEndpoint;
  const media = (type: string, body: string, id: string, attrs = "") =>
    internal.applyMediaPayload(type, id, parseMosXml(`<mos><${type}${attrs}>${body}</${type}></mos>`), source);
  return {
    service,
    internal,
    receive,
    inventory,
    media,
    acks,
    saves,
    logger,
    persistence,
    stored: () => stored,
    fail: (callback: typeof failSave) => {
      failSave = callback;
    }
  };
}

describe("MOS rundown catalog recovery", () => {
  it("durably seeds all missing original IDs before readiness and leaves known records unchanged", () => {
    const f = fixture();
    f.inventory([clip("ONE", "00:00:10:00")]);
    f.receive("roList", `<roID>12</roID>${story("one", "ONE")}${story("two", "MISSING")}`);
    expect(f.saves[0].objects).toMatchObject({ one: { objAir: "NOTREADY", objDur: 0, objRev: 1 }, two: { objAir: "NOTREADY", objDur: 0 } });
    expect(f.service.getObject("one")).toMatchObject({ objID: "one", objSlug: "ONE", objAir: "READY", objDur: 500, status: "UPDATED" });
    expect(f.service.getObject("two")).toMatchObject({ objAir: "NOTREADY", objDur: 0 });
    const known = f.service.getObject("one");
    const saveCount = f.saves.length;
    f.receive("roReplace", `<roID>12</roID>${story("one", "WRONG")}`);
    expect(f.service.getObject("one")).toEqual(known);
    expect(f.service.getObject("two")).not.toBeNull();
    expect(f.saves).toHaveLength(saveCount);
    const restarted = fixture(f.stored());
    expect(restarted.service.getObject("one")).toEqual(known);
    expect(
      f.service
        .snapshot()
        .debugLog.filter((entry) => entry.messageType === "mosObj")
        .every((entry) => entry.rawXml.includes("<status>UPDATED</status>"))
    ).toBe(true);
    expect(f.stored().receipts).toEqual({});
  });

  it("waits for complete current inventory and actual duration instead of rundown READY/duration", () => {
    const f = fixture();
    f.inventory([clip("ONE", "00:00:10:00")], false);
    f.receive("roList", `<roID>12</roID>${story("one", "ONE").replace("</item>", "<objAir>READY</objAir><objDur>999</objDur></item>")}`);
    expect(f.service.getObject("one")).toMatchObject({ objAir: "NOTREADY", objDur: 0 });
    const durationNeeded = vi.fn();
    f.service.onDurationNeeded(durationNeeded);
    f.inventory([clip("ONE")]);
    expect(durationNeeded).toHaveBeenCalledExactlyOnceWith("ONE");
    expect(f.service.getObject("one")?.objAir).toBe("NOTREADY");
    f.inventory([clip("ONE", "00:00:10:00")], true, true);
    expect(f.service.getObject("one")?.objAir).toBe("NOTREADY");
    f.inventory([clip("ONE", "00:00:10:00")]);
    expect(f.service.getObject("one")).toMatchObject({ objAir: "READY", objDur: 500 });
  });

  it("commits the rundown and whole catalog before synchronous duration/status callbacks and never reverts READY", () => {
    const f = fixture();
    f.inventory([clip("ONE"), clip("TWO", "00:00:05:00")]);
    const observations: boolean[] = [];
    f.service.onStatus(() =>
      observations.push(f.service.snapshot().rundownStories.length === 2 && Boolean(f.stored().objects.one && f.stored().objects.two))
    );
    f.service.onDurationNeeded(() => {
      expect(Object.keys(f.stored().objects)).toEqual(["one", "two"]);
      f.inventory([clip("ONE", "00:00:10:00"), clip("TWO", "00:00:05:00")]);
    });
    f.receive("roList", `<roID>12</roID>${story("one", "ONE")}${story("two", "TWO")}`);
    expect(observations.length).toBeGreaterThan(0);
    expect(observations.every(Boolean)).toBe(true);
    expect(f.service.getObject("one")).toMatchObject({ objAir: "READY", objDur: 500 });
    const updates = f.service
      .snapshot()
      .debugLog.filter((entry) => entry.messageType === "mosObj")
      .map((entry) => entry.rawXml);
    expect(updates.every((xml) => xml.includes("<objAir>READY</objAir>"))).toBe(true);
  });

  it("recovers story-bearing roCreate and accepted selected/background incremental messages", () => {
    const f = fixture();
    f.receive("roCreate", `<roID>new</roID>${story("created")}`);
    f.receive("roList", `<roID>12</roID>${story("base")}`);
    f.receive("roList", `<roID>background</roID>${story("background")}`);
    f.receive("roStoryAppend", `<roID>12</roID>${story("append")}`);
    f.receive("roStoryInsert", `<roID>12</roID><storyID>s-base</storyID>${story("insert")}`);
    f.receive("roStoryReplace", `<roID>12</roID>${story("base", "REPLACED", "replacement")}`);
    f.receive("roElementAction", `<roID>12</roID><element_source>${story("element")}</element_source>`, ' operation="REPLACE"');
    f.receive("roStorySend", `<roID>background</roID>${story("sent")}`);
    f.receive("roStoryReplace", `<roID>background</roID>${story("background", "NEW", "bg-replacement")}`);
    f.receive("roCreate", `<roID>background</roID>${story("bg-created")}`);
    expect(f.service.snapshot().selectedRundownId).toBe("12");
    expect(f.service.snapshot().objects.map((object) => object.objID)).toEqual(
      expect.arrayContaining([
        "created",
        "base",
        "background",
        "append",
        "insert",
        "replacement",
        "element",
        "sent",
        "bg-replacement",
        "bg-created"
      ])
    );
  });

  it("retries failed recovery after a partial story-send while preserving merged items in selected/background rundowns", () => {
    const f = fixture();
    f.receive("roList", "<roID>12</roID>");
    f.fail(() => true);
    f.receive("roList", `<roID>background</roID>${story("bg")}`);
    f.receive("roStoryAppend", `<roID>12</roID>${story("selected")}`);
    expect(f.service.snapshot().lastError).toContain("disk full");
    f.internal.clearTransientError();
    expect(f.service.snapshot().lastError).toContain("disk full");
    expect(f.service.snapshot().rundownStories).toHaveLength(1);
    f.fail(() => false);
    f.receive("roStorySend", "<roID>background</roID><storyID>s-bg</storyID><storySlug>Edited</storySlug>");
    f.receive("roStorySend", "<roID>12</roID><storyID>s-selected</storyID><storyNum>2</storyNum>");
    expect(
      f.service
        .snapshot()
        .objects.map((object) => object.objID)
        .sort()
    ).toEqual(["bg", "selected"]);
    expect(f.service.snapshot().lastError).toBe("");
  });

  it("retries readiness persistence after the NOTREADY seed was saved successfully", () => {
    const f = fixture();
    f.inventory([clip("ONE", "00:00:10:00")]);
    f.fail((state) => state.objects.one?.objAir === "READY");
    f.receive("roList", `<roID>12</roID>${story("one", "ONE")}`);
    expect(f.service.getObject("one")?.objAir).toBe("NOTREADY");
    expect(f.service.snapshot().lastError).toContain("disk full");
    f.fail(() => false);
    f.receive("roStorySend", "<roID>12</roID><storyID>s-one</storyID><storyNum>2</storyNum>");
    expect(f.service.getObject("one")?.objAir).toBe("READY");
    expect(f.service.snapshot().lastError).toBe("");
  });

  it("skips malformed, conflicting and foreign references while continuing valid recovery", () => {
    const f = fixture();
    f.receive("roList", story("no-rundown"));
    expect(f.service.snapshot().objects).toEqual([]);
    f.receive(
      "roList",
      `<roID>12</roID>${story("bad", "ONE")}${story("duplicate", "TWO", "bad")}${story("empty", "")}${story("good")}${story("foreign").replace("<mosID>DEV</mosID>", "<mosID>OTHER</mosID>")}`
    );
    expect(f.service.snapshot().objects.map((object) => object.objID)).toEqual(["good"]);
    expect(f.logger.write).toHaveBeenCalledWith(
      "WARN",
      "MOS rundown object recovery skipped references",
      expect.objectContaining({ roID: "12" }),
      "mos"
    );
    expect(f.service.snapshot().rundownStories).toHaveLength(5);
  });

  it("does not resurrect objects just by restoring an old offline cache or accepting roDelete", () => {
    const f = fixture();
    f.fail(() => true);
    f.receive("roList", `<roID>12</roID>${story("old")}`);
    f.fail(() => false);
    f.receive("roDelete", "<roID>12</roID>");
    expect(f.service.loadRundown("12")).toBe(true);
    expect(f.service.snapshot().objects).toEqual([]);
    f.receive("roList", `<roID>12</roID>${story("old")}`);
    expect(f.service.getObject("old")).not.toBeNull();
  });

  it("keeps normal create/update/delete and Content Sync operating with recovered IDs", () => {
    const f = fixture();
    f.receive("roList", `<roID>12</roID>${story("historical", "OLD")}`);
    f.media("mosObjCreate", "<objSlug>NEW</objSlug>", "100");
    expect(f.service.snapshot().objects.find((object) => object.objSlug === "NEW")?.objID).toMatch(/^ABSMOS-[0-9a-f-]{36}$/);
    f.media("mosObjCreate", "<objSlug>OLD</objSlug>", "101");
    expect(f.acks.at(-1)).toContain("<status>NACK</status>");
    f.media("mosReqObjAction", "<objSlug>RENAMED</objSlug>", "102", ' operation="UPDATE" objID="historical"');
    expect(f.service.getObject("historical")?.objSlug).toBe("RENAMED");
    f.media("mosReqAll", "", "103");
    const payloads: string[] = [];
    vi.spyOn(f.internal.endpoints.mediaClient, "canSend").mockReturnValue(true);
    vi.spyOn(f.internal.endpoints.mediaClient, "send").mockImplementation((xml) => {
      payloads.push(xml);
      return true;
    });
    f.internal.mediaQueue.setWritable(true);
    for (let i = 0; i < 5; i++) f.internal.mediaQueue.acknowledge(f.internal.mediaQueue.snapshot().inFlight ?? "");
    expect(payloads.find((xml) => xml.includes("<mosListAll>"))).toContain("<objID>historical</objID>");
    f.media("mosReqObjAction", "", "104", ' operation="DELETE" objID="historical"');
    expect(f.service.getObject("historical")?.deleted).toBe(true);
    f.receive("roList", `<roID>12</roID>${story("historical", "OLD")}`);
    expect(f.service.getObject("historical")?.deleted).toBe(true);
  });

  it("processes incoming endpoint messages with the standard ACK flow and no network connection", async () => {
    const f = fixture();
    const sent: string[] = [];
    const source = {
      name: "rundownListener",
      role: "listener",
      send: (xml: string) => {
        sent.push(xml);
        return true;
      }
    };
    f.internal.endpoints.rundownListener.emit(
      "message",
      `<mos><mosID>DEV</mosID><ncsID>OCTOPUS</ncsID><messageID>9</messageID><roStoryAppend><roID>12</roID>${story("ignored")}</roStoryAppend></mos>`,
      source
    );
    await vi.waitFor(() => expect(f.service.snapshot().lastReceivedType).toBe("roStoryAppend"));
    expect(getMosMessageBody(parseMosXml(sent[0]), "roAck")).toMatchObject({ roID: 12 });
    expect(f.service.snapshot().objects).toEqual([]);
    f.internal.endpoints.rundownListener.emit(
      "message",
      `<mos><mosID>DEV</mosID><ncsID>OCTOPUS</ncsID><messageID>10</messageID><roCreate><roID>12</roID>${story("accepted")}</roCreate></mos>`,
      source
    );
    await vi.waitFor(() => expect(f.service.getObject("accepted")?.objID).toBe("accepted"));
    expect(sent[1]).toContain("<roAck>");
    expect(f.service.getObject("accepted")?.objID).toBe("accepted");
  });

  it("does not recover late incoming objects during intentional MOS disconnect", async () => {
    const f = fixture();
    await f.service.prepareForDisconnect();
    f.receive("roList", `<roID>12</roID>${story("late")}`);
    f.inventory([clip("late", "00:00:10:00")]);
    expect(f.service.snapshot().objects).toEqual([]);
    expect(f.saves).toEqual([]);
  });
});
