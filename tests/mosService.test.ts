import { describe, expect, it, vi } from "vitest";
import { MosService } from "../src/main/mos/mosService.js";
import { MosAckQueue } from "../src/main/mos/mosAckQueue.js";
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
  newsroomMappingMode: "legacy-fields",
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

describe("MosService object protocol", () => {
  it("creates, updates, rejects duplicates, deletes, and returns active objects for Content Sync", () => {
    const sentAcks: string[] = [];
    const queued: string[] = [];
    let persisted = {};
    const service = new MosService(
      settings,
      { write: vi.fn(async () => undefined) },
      {
        load: () => persisted,
        save: (catalog) => (persisted = catalog)
      }
    );
    const internals = service as unknown as {
      mediaQueue: MosAckQueue;
      applyMediaPayload: (
        messageType: string,
        messageID: string,
        parsed: unknown,
        source: { name: "mediaListener"; role: "listener"; send: (xml: string) => boolean }
      ) => void;
    };
    internals.mediaQueue = new MosAckQueue((xml) => {
      queued.push(xml);
      return true;
    });
    internals.mediaQueue.setWritable(true);
    const source = {
      name: "mediaListener" as const,
      role: "listener" as const,
      send: (xml: string) => {
        sentAcks.push(xml);
        return true;
      }
    };

    internals.applyMediaPayload(
      "mosObjCreate",
      "10",
      parseMosXml("<mos><mosObjCreate><objSlug>CLIP_A</objSlug><createdBy>editor</createdBy></mosObjCreate></mos>"),
      source
    );
    const created = service.snapshot().objects[0];
    expect(created).toMatchObject({ objSlug: "CLIP_A", status: "NEW", objAir: "NOTREADY", objDur: 0 });
    expect(sentAcks[0]).toContain("<status>ACK</status>");
    expect(sentAcks[0]).toContain(created.objID);

    internals.applyMediaPayload(
      "mosObjCreate",
      "11",
      parseMosXml("<mos><mosObjCreate><objSlug> clip_a </objSlug></mosObjCreate></mos>"),
      source
    );
    expect(sentAcks[1]).toContain("<status>NACK</status>");
    expect(service.snapshot().objects).toHaveLength(1);

    internals.mediaQueue.acknowledge("1");
    internals.applyMediaPayload(
      "mosReqObjAction",
      "12",
      parseMosXml(
        `<mos><mosReqObjAction><objAction>UPDATE</objAction><objID>${created.objID}</objID><objSlug>CLIP_B</objSlug></mosReqObjAction></mos>`
      ),
      source
    );
    expect(service.snapshot().objects[0]).toMatchObject({ objID: created.objID, objSlug: "CLIP_B", status: "UPDATED" });

    internals.applyMediaPayload("mosReqAll", "13", parseMosXml("<mos><mosReqAll/></mos>"), source);
    expect(internals.mediaQueue.snapshot().pending).toBeGreaterThan(0);
    internals.mediaQueue.acknowledge("2");
    expect(queued.some((xml) => xml.includes("<mosListAll>") && xml.includes("<objSlug>CLIP_B</objSlug>"))).toBe(true);
    internals.mediaQueue.acknowledge("3");

    internals.applyMediaPayload(
      "mosReqObjAction",
      "14",
      parseMosXml(`<mos><mosReqObjAction><action>DELETE</action><objID>${created.objID}</objID></mosReqObjAction></mos>`),
      source
    );
    expect(service.snapshot().objects[0]).toMatchObject({ objID: created.objID, deleted: true, status: "DELETED" });
    expect(queued.some((xml) => xml.includes("<mosObj>") && xml.includes("<status>DELETED</status>"))).toBe(true);
  });

  it("publishes READY only when inventory duration is known and converts frames to objTB", () => {
    const service = new MosService(settings, { write: vi.fn(async () => undefined) });
    const internals = service as unknown as {
      applyMediaPayload: (
        messageType: string,
        messageID: string,
        parsed: unknown,
        source: { name: "mediaListener"; role: "listener"; send: () => boolean }
      ) => void;
    };
    internals.applyMediaPayload("mosObjCreate", "1", parseMosXml("<mos><mosObjCreate><objSlug>CLIP_A</objSlug></mosObjCreate></mos>"), {
      name: "mediaListener",
      role: "listener",
      send: () => true
    });

    service.reconcileInventory([{ id: "1", name: "CLIP_A", folder: "", fullPath: "CLIP_A", commandId: "CLIP_A", online: true }], 25);
    expect(service.snapshot().objects[0]).toMatchObject({ objAir: "NOTREADY", objDur: 0 });

    service.reconcileInventory(
      [
        {
          id: "1",
          name: "CLIP_A",
          folder: "",
          fullPath: "CLIP_A",
          commandId: "CLIP_A",
          online: true,
          duration: "00:00:10:00"
        }
      ],
      25
    );
    expect(service.snapshot().objects[0]).toMatchObject({ objAir: "READY", objDur: 500 });
  });

  it("suppresses unchanged item status and channel messages", () => {
    const service = new MosService(settings, { write: vi.fn(async () => undefined) });
    const input = { roID: "r", storyID: "s", itemID: "i", objID: "o", status: "READY" as const, itemChannel: "A" as const };

    expect(service.publishItemStatus(input)).toBe(true);
    expect(service.publishItemStatus(input)).toBe(false);
    expect(service.publishItemStatus({ ...input, itemChannel: "B" })).toBe(true);
  });
});
