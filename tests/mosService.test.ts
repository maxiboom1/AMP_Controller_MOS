import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MosEndpoint } from "../src/main/mos/mosEndpoint.js";
import { MosService } from "../src/main/mos/mosService.js";
import { MosAckQueue } from "../src/main/mos/mosAckQueue.js";
import type { MosObjectCatalogService } from "../src/main/mos/mosObjectCatalog.js";
import { getMosMessageBody, parseMosXml } from "../src/main/mos/mosXml.js";
import type { AppSettings, MosMediaState } from "../src/shared/types.js";

const settings: AppSettings = {
  triaIp: "192.168.10.42",
  port: 3811,
  workingFolder: "IMPORTS",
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
  ampLoggingLevel: "normal",
  mosLoggingLevel: "normal",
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
  it("retains only configured DEV items through full refreshes and selected/background story updates", () => {
    const service = new MosService({ ...settings, mos: { ...settings.mos, mosID: "DEV" } }, { write: vi.fn(async () => undefined) });
    const internals = service as unknown as {
      applyRundownPayload: (messageType: string, parsed: unknown) => void;
    };
    const story = (slug: string) => `<story><storyID>a</storyID><storySlug>${slug}</storySlug>
      <item><itemID>dev</itemID><mosID>DEV</mosID><objID>dev-object</objID><objSlug>DEV_CLIP</objSlug></item>
      <item><itemID>production</itemID><mosID>ABSMOS</mosID><objID>other-object</objID></item></story>`;
    const receive = (type: string, body: string) =>
      internals.applyRundownPayload(type, parseMosXml(`<mos><${type}>${body}</${type}></mos>`));
    const expectDev = (slug: string) => {
      expect(service.snapshot().rundownStories[0]).toMatchObject({ storySlug: slug, items: [{ itemID: "dev", objID: "dev-object" }] });
      expect(service.snapshot().rundownStories[0].items).toHaveLength(1);
    };

    receive("roList", `<roID>12</roID>${story("Initial")}`);
    expectDev("Initial");
    receive("roReplace", `<roID>12</roID>${story("Refreshed")}`);
    expectDev("Refreshed");
    receive("roStorySend", `<roID>12</roID>${story("Edited")}`);
    expectDev("Edited");
    receive("roDelete", "<roID>12</roID>");
    receive("roList", `<roID>13</roID><story><storyID>b</storyID></story>`);
    expect(service.snapshot().selectedRundownId).toBe("13");
    receive("roStorySend", `<roID>12</roID>${story("Background send")}`);
    receive("roStoryReplace", `<roID>12</roID>${story("Background replace")}`);
    receive("roDelete", "<roID>12</roID>");
    expect(service.loadRundown("12")).toBe(true);
    expectDev("Background replace");
    service.shutdown();
  });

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
    expect(service.activeRundowns()).toMatchObject([
      { roID: "A", stories: [{ storyID: "a" }] },
      { roID: "B", stories: [{ storyID: "b", storySlug: "After" }] }
    ]);
    internals.applyRundownPayload("roDelete", parseMosXml("<mos><roDelete><roID>B</roID></roDelete></mos>"));
    expect(service.activeRundowns().map((rundown) => rundown.roID)).toEqual(["A"]);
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
      parseMosXml(`<mos><mosReqObjAction operation="UPDATE" objID="${created.objID}"><objSlug>CLIP_B</objSlug></mosReqObjAction></mos>`),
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
      parseMosXml(`<mos><mosReqObjAction operation="DELETE" objID="${created.objID}"/></mos>`),
      source
    );
    expect(service.snapshot().objects[0]).toMatchObject({ objID: created.objID, deleted: true, status: "DELETED" });
    expect(queued.some((xml) => xml.includes("<mosObj>") && xml.includes("<status>DELETED</status>"))).toBe(true);
    internals.mediaQueue.acknowledge(internals.mediaQueue.snapshot().inFlight ?? "");
    internals.applyMediaPayload("mosReqAll", "15", parseMosXml("<mos><mosReqAll/></mos>"), source);
    expect(queued.at(-1)).toContain("<mosListAll>");
    expect(queued.at(-1)).not.toContain("CLIP_B");
  });

  it("logs a rejected object operation without turning it into a connection error", () => {
    const logger = { write: vi.fn(async () => undefined) };
    const sent: string[] = [];
    const service = new MosService(settings, logger);
    const internals = service as unknown as {
      applyMediaPayload: (
        messageType: string,
        messageID: string,
        parsed: unknown,
        source: { name: "mediaListener"; role: "listener"; send: (xml: string) => boolean }
      ) => void;
    };
    internals.applyMediaPayload(
      "mosReqObjAction",
      "30306",
      parseMosXml('<mos><mosReqObjAction operation="RENAME" objID="ABSMOS-missing"><objSlug>CLIP</objSlug></mosReqObjAction></mos>'),
      {
        name: "mediaListener",
        role: "listener",
        send: (xml) => {
          sent.push(xml);
          return true;
        }
      }
    );

    expect(sent[0]).toContain("<status>NACK</status>");
    expect(service.snapshot().lastError).toBe("");
    expect(logger.write).toHaveBeenCalledWith(
      "WARN",
      "MOS mosAck NACK",
      expect.objectContaining({ messageID: "30306", accepted: false, objID: "ABSMOS-missing" }),
      "mos"
    );
    expect(logger.write).toHaveBeenCalledWith(
      "WARN",
      "MOS object request rejected",
      expect.objectContaining({ action: "RENAME", description: expect.stringContaining("Unsupported") }),
      "mos"
    );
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

  it("creates READY immediately from a complete cached inventory and requests missing duration with priority", () => {
    const queued: string[] = [];
    const requested: string[] = [];
    const service = new MosService(settings, { write: vi.fn(async () => undefined) });
    const internals = service as unknown as {
      mediaQueue: MosAckQueue;
      applyMediaPayload: (
        messageType: string,
        messageID: string,
        parsed: unknown,
        source: { name: "mediaListener"; role: "listener"; send: () => boolean }
      ) => void;
    };
    internals.mediaQueue = new MosAckQueue((xml) => {
      queued.push(xml);
      return true;
    });
    internals.mediaQueue.setWritable(true);
    service.onDurationNeeded((commandId) => requested.push(commandId));
    service.updateInventorySnapshot({
      loading: false,
      complete: true,
      frameRate: 25,
      clips: [
        {
          id: "ready",
          name: "READY_CLIP",
          folder: "IMPORTS",
          fullPath: "IMPORTS/READY_CLIP",
          commandId: "READY_CLIP",
          online: true,
          duration: "00:00:08:00"
        },
        {
          id: "pending",
          name: "PENDING_CLIP",
          folder: "IMPORTS",
          fullPath: "IMPORTS/PENDING_CLIP",
          commandId: "PENDING_CLIP",
          online: true
        }
      ]
    });
    const source = { name: "mediaListener" as const, role: "listener" as const, send: () => true };

    internals.applyMediaPayload(
      "mosObjCreate",
      "ready-create",
      parseMosXml("<mos><mosObjCreate><objSlug>READY_CLIP</objSlug></mosObjCreate></mos>"),
      source
    );
    expect(service.snapshot().objects[0]).toMatchObject({ objAir: "READY", objDur: 400, status: "NEW" });
    expect(queued[0]).toContain("<objAir>READY</objAir>");
    expect(queued[0]).toContain("<objDur>400</objDur>");

    internals.applyMediaPayload(
      "mosObjCreate",
      "pending-create",
      parseMosXml("<mos><mosObjCreate><objSlug>PENDING_CLIP</objSlug></mosObjCreate></mos>"),
      source
    );
    expect(service.snapshot().objects.find((entry) => entry.objSlug === "PENDING_CLIP")).toMatchObject({
      objAir: "NOTREADY",
      objDur: 0
    });
    expect(requested).toEqual(["PENDING_CLIP"]);

    service.updateInventorySnapshot({
      loading: false,
      complete: true,
      frameRate: 25,
      clips: [
        {
          id: "pending",
          name: "PENDING_CLIP",
          folder: "IMPORTS",
          fullPath: "IMPORTS/PENDING_CLIP",
          commandId: "PENDING_CLIP",
          online: true,
          duration: "00:00:04:00"
        }
      ]
    });
    expect(service.snapshot().objects.find((entry) => entry.objSlug === "PENDING_CLIP")).toMatchObject({
      objAir: "READY",
      objDur: 200,
      status: "UPDATED"
    });
  });

  it("preserves cached readiness during loading, reevaluates renamed clips, and only trusts complete inventory", () => {
    const service = new MosService(settings, { write: vi.fn(async () => undefined) });
    const internals = service as unknown as {
      applyMediaPayload: (
        messageType: string,
        messageID: string,
        parsed: unknown,
        source: { name: "mediaListener"; role: "listener"; send: () => boolean }
      ) => void;
    };
    const source = { name: "mediaListener" as const, role: "listener" as const, send: () => true };
    service.updateInventorySnapshot({
      loading: false,
      complete: true,
      frameRate: 25,
      clips: [
        {
          id: "a",
          name: "CLIP_A",
          folder: "",
          fullPath: "CLIP_A",
          commandId: "CLIP_A",
          online: true,
          duration: "00:00:05:00"
        }
      ]
    });
    internals.applyMediaPayload(
      "mosObjCreate",
      "create",
      parseMosXml("<mos><mosObjCreate><objSlug>CLIP_A</objSlug></mosObjCreate></mos>"),
      source
    );
    const created = service.snapshot().objects[0];
    expect(created.objAir).toBe("READY");

    service.updateInventorySnapshot({ loading: true, complete: false, frameRate: 25, clips: [] });
    expect(service.getObject(created.objID)).toMatchObject({ objAir: "READY", objDur: 250 });

    service.updateInventorySnapshot({
      loading: false,
      complete: true,
      frameRate: 25,
      clips: [
        {
          id: "b",
          name: "CLIP_B",
          folder: "",
          fullPath: "CLIP_B",
          commandId: "CLIP_B",
          online: true,
          duration: "00:00:06:00"
        }
      ]
    });
    expect(service.getObject(created.objID)).toMatchObject({ objAir: "NOTREADY", objDur: 0 });
    internals.applyMediaPayload(
      "mosReqObjAction",
      "rename",
      parseMosXml(`<mos><mosReqObjAction operation="UPDATE" objID="${created.objID}"><objSlug>CLIP_B</objSlug></mosReqObjAction></mos>`),
      source
    );
    expect(service.getObject(created.objID)).toMatchObject({ objID: created.objID, objSlug: "CLIP_B", objAir: "READY", objDur: 300 });
  });

  it("replays crash-safe create requests and compacts acknowledged deletion tombstones while retaining receipts", () => {
    let persisted: MosMediaState = { schemaVersion: 2, objects: {}, receipts: {} };
    const persistence = {
      load: () => persisted,
      save: (state: MosMediaState) => (persisted = state)
    };
    const sourceAcks: string[] = [];
    const source = {
      name: "mediaListener" as const,
      role: "listener" as const,
      send: (xml: string) => {
        sourceAcks.push(xml);
        return true;
      }
    };
    const first = new MosService(settings, { write: vi.fn(async () => undefined) }, persistence);
    const firstInternals = first as unknown as {
      applyMediaPayload: (messageType: string, messageID: string, parsed: unknown, source: typeof source) => void;
    };
    const createXml = parseMosXml("<mos><mosObjCreate><objSlug>CRASH_SAFE</objSlug></mosObjCreate></mos>");
    firstInternals.applyMediaPayload("mosObjCreate", "operation-1", createXml, source);
    const objID = first.snapshot().objects[0].objID;

    const restarted = new MosService(settings, { write: vi.fn(async () => undefined) }, persistence);
    const queued: string[] = [];
    const restartedInternals = restarted as unknown as {
      mediaQueue: MosAckQueue;
      applyMediaPayload: (messageType: string, messageID: string, parsed: unknown, source: typeof source) => void;
      replayPendingDeletions: () => void;
      handleMediaAcknowledgement: (messageID: string) => boolean;
    };
    restartedInternals.mediaQueue = new MosAckQueue((xml) => {
      queued.push(xml);
      return true;
    });
    restartedInternals.mediaQueue.setWritable(true);
    restartedInternals.applyMediaPayload("mosObjCreate", "operation-1", createXml, source);
    expect(restarted.snapshot().objects).toHaveLength(1);
    expect(restarted.snapshot().objects[0].objID).toBe(objID);
    expect(sourceAcks.at(-1)).toContain(objID);

    restartedInternals.mediaQueue.acknowledge(restartedInternals.mediaQueue.snapshot().inFlight ?? "");
    restartedInternals.applyMediaPayload(
      "mosReqObjAction",
      "operation-2",
      parseMosXml(`<mos><mosReqObjAction operation="DELETE" objID="${objID}"/></mos>`),
      source
    );
    expect(persisted.objects[objID]).toMatchObject({ deleted: true, status: "DELETED" });

    const deletionRestart = new MosService(settings, { write: vi.fn(async () => undefined) }, persistence);
    const deletionRestartInternals = deletionRestart as unknown as {
      mediaQueue: MosAckQueue;
      replayPendingDeletions: () => void;
      handleMediaAcknowledgement: (messageID: string) => boolean;
    };
    deletionRestartInternals.mediaQueue = new MosAckQueue((xml) => {
      queued.push(xml);
      return true;
    });
    deletionRestartInternals.mediaQueue.setWritable(true);
    deletionRestartInternals.replayPendingDeletions();
    const deletionMessageID = deletionRestartInternals.mediaQueue.snapshot().inFlight;
    expect(deletionMessageID).not.toBeNull();
    expect(queued.at(-1)).toContain("<status>DELETED</status>");
    expect(deletionRestartInternals.handleMediaAcknowledgement(deletionMessageID ?? "")).toBe(true);
    expect(deletionRestart.snapshot().objects).toEqual([]);
    expect(persisted.objects).toEqual({});
    expect(Object.values(persisted.receipts)).toEqual(
      expect.arrayContaining([expect.objectContaining({ action: "DELETE", accepted: true, objID })])
    );

    const afterAckRestart = new MosService(settings, { write: vi.fn(async () => undefined) }, persistence);
    const afterAckInternals = afterAckRestart as unknown as {
      applyMediaPayload: (messageType: string, messageID: string, parsed: unknown, source: typeof source) => void;
    };
    afterAckInternals.applyMediaPayload(
      "mosReqObjAction",
      "operation-2",
      parseMosXml(`<mos><mosReqObjAction operation="DELETE" objID="${objID}"/></mos>`),
      source
    );
    expect(afterAckRestart.snapshot().objects).toEqual([]);
    expect(sourceAcks.at(-1)).toContain("<status>ACK</status>");
  });

  it("suppresses unchanged item status and channel messages", () => {
    const service = new MosService(settings, { write: vi.fn(async () => undefined) });
    const input = { roID: "r", storyID: "s", itemID: "i", objID: "o", status: "READY" as const, itemChannel: "A" as const };

    expect(service.publishItemStatus(input)).toBe(true);
    expect(service.publishItemStatus(input)).toBe(false);
    expect(service.publishItemStatus({ ...input, itemChannel: "B" })).toBe(true);
    expect(service.publishItemStatus({ ...input, itemChannel: null })).toBe(true);
    expect(service.publishItemStatus({ ...input, itemChannel: null })).toBe(false);
  });

  it("reasserts item status after a full rundown refresh", () => {
    const service = new MosService(settings, { write: vi.fn(async () => undefined) });
    const internals = service as unknown as { applyRundownPayload: (messageType: string, parsed: unknown) => void };
    const input = { roID: "12", storyID: "s", itemID: "i", objID: "o", status: "READY" as const, itemChannel: "A" as const };

    expect(service.publishItemStatus(input)).toBe(true);
    expect(service.publishItemStatus(input)).toBe(false);
    internals.applyRundownPayload("roList", parseMosXml("<mos><roList><roID>12</roID><story><storyID>s</storyID></story></roList></mos>"));
    expect(service.publishItemStatus(input)).toBe(true);
  });

  it("reasserts an explicit cleared channel after a full rundown refresh", () => {
    const service = new MosService(settings, { write: vi.fn(async () => undefined) });
    const internals = service as unknown as { applyRundownPayload: (messageType: string, parsed: unknown) => void };
    const input = { roID: "12", storyID: "s", itemID: "i", objID: "o", status: "READY" as const, itemChannel: null };

    expect(service.publishItemStatus(input)).toBe(true);
    expect(service.publishItemStatus(input)).toBe(false);
    internals.applyRundownPayload("roList", parseMosXml("<mos><roList><roID>12</roID><story><storyID>s</storyID></story></roList></mos>"));
    expect(service.publishItemStatus(input)).toBe(true);
  });
});

describe("MOS intentional-disconnect and normal-close readiness", () => {
  const services: MosService[] = [];
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    services.splice(0).forEach((service) => service.shutdown());
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  function fixture(connected = true, writable = true, mediaWritable = writable) {
    const at = "2026-11-30T00:00:00Z";
    const media: MosMediaState = {
      schemaVersion: 2,
      objects: {
        shared: {
          objID: "shared",
          objSlug: "CLIP",
          objType: "VIDEO",
          objTB: 50,
          objRev: 1,
          objDur: 500,
          objAir: "READY",
          status: "NEW",
          createdBy: "test",
          created: at,
          changedBy: "test",
          changed: at,
          deleted: false
        }
      },
      receipts: {}
    };
    const save = vi.fn((state: MosMediaState) => state);
    const logger = { write: vi.fn(async () => undefined) };
    const service = new MosService({ ...settings, mos: { ...settings.mos, mosID: "DEV" } }, logger as never, { load: () => media, save });
    services.push(service);
    const internal = service as unknown as {
      connected: boolean;
      endpoints: { rundownClient: MosEndpoint; rundownListener: MosEndpoint; mediaClient: MosEndpoint; mediaListener: MosEndpoint };
      rundownQueue: MosAckQueue;
      mediaQueue: MosAckQueue;
      applyRundownPayload: (type: string, data: unknown) => void;
    };
    const receive = (type: string, body: string) =>
      internal.applyRundownPayload(type, parseMosXml(`<mos><${type}>${body}</${type}></mos>`));
    const item = (story: string, device = "DEV") =>
      `<story><storyID>${story}</storyID><item><itemID>1</itemID><mosID>${device}</mosID><objID>shared</objID><objSlug>CLIP</objSlug></item></story>`;
    receive("roList", `<roID>12</roID>${item("s1")}${item("s2")}${item("production", "ABSMOS")}`);
    receive("roList", `<roID>13</roID>${item("background")}`);
    receive("roList", `<roID>14</roID>${item("offline")}`);
    receive("roDelete", "<roID>14</roID>");
    internal.connected = connected;
    const socket = internal.endpoints.rundownClient;
    vi.spyOn(socket, "canSend").mockReturnValue(writable);
    vi.spyOn(internal.endpoints.rundownListener, "canSend").mockReturnValue(false);
    const mediaSocket = internal.endpoints.mediaClient;
    vi.spyOn(mediaSocket, "canSend").mockReturnValue(mediaWritable);
    vi.spyOn(internal.endpoints.mediaListener, "canSend").mockReturnValue(false);
    // Never open network sockets, including reconnect tests.
    for (const endpoint of Object.values(internal.endpoints)) {
      vi.spyOn(endpoint, "start").mockImplementation(() => {
        endpoint.emit("status", { name: endpoint.name, state: "connected", lastMessage: "Test connection" });
      });
    }
    const sent: string[] = [];
    vi.spyOn(socket, "send").mockImplementation((xml) => {
      sent.push(xml);
      return true;
    });
    const mediaSent: string[] = [];
    vi.spyOn(mediaSocket, "send").mockImplementation((xml) => {
      mediaSent.push(xml);
      return true;
    });
    internal.rundownQueue.setWritable(writable);
    internal.mediaQueue.setWritable(mediaWritable);
    const input = { roID: "12", storyID: "s1", itemID: "1", objID: "shared", status: "READY" as const, itemChannel: "A" as const };
    const ack = (xml: string) => {
      const parsed = parseMosXml(xml) as { mos: { messageID: string | number; roElementStat: { roID: string | number } } };
      socket.emit(
        "message",
        `<mos><messageID>${parsed.mos.messageID}</messageID><roAck><roID>${parsed.mos.roElementStat.roID}</roID><roStatus>OK</roStatus></roAck></mos>`,
        socket
      );
    };
    const mediaAck = (xml: string) => {
      const parsed = parseMosXml(xml) as { mos: { messageID: string | number } };
      mediaSocket.emit(
        "message",
        `<mos><messageID>${parsed.mos.messageID}</messageID><mosAck><status>ACK</status></mosAck></mos>`,
        mediaSocket
      );
    };
    const drain = async () => {
      let mediaIndex = 0;
      let itemIndex = 0;
      while (mediaIndex < mediaSent.length || itemIndex < sent.length) {
        if (mediaIndex < mediaSent.length) mediaAck(mediaSent[mediaIndex++]);
        if (itemIndex < sent.length) {
          const xml = sent[itemIndex++];
          if (xml.includes("<roElementStat")) ack(xml);
        }
        await vi.advanceTimersByTimeAsync(20);
      }
    };
    return { service, sent, socket, mediaSent, mediaSocket, input, ack, mediaAck, drain, save, logger, media };
  }

  it("sends every active DEV use and object NOTREADY, preserves duration/channel, and waits for both acknowledgement types", async () => {
    const f = fixture();
    f.service.publishItemStatus(f.input);
    const stale = f.sent[0];
    const start = f.sent.length;
    const closing = f.service.prepareForShutdown();
    expect(f.service.prepareForShutdown()).toBe(closing);
    let done = false;
    void closing.then(() => {
      done = true;
    });
    f.ack(stale);
    await vi.advanceTimersByTimeAsync(20);
    expect(done).toBe(false);
    expect(f.mediaSent).toHaveLength(1);
    expect(getMosMessageBody(parseMosXml(f.mediaSent[0]), "mosObj")).toMatchObject({
      objID: "shared",
      objAir: "NOTREADY",
      objDur: 500,
      objRev: 2
    });
    for (let index = start; index < f.sent.length; index++) {
      f.ack(f.sent[index]);
      await vi.advanceTimersByTimeAsync(20);
    }
    expect(done).toBe(false);
    f.mediaAck(f.mediaSent[0]);
    await vi.advanceTimersByTimeAsync(20);
    await closing;
    const updates = f.sent.slice(start).map((xml) => getMosMessageBody(parseMosXml(xml), "roElementStat"));
    expect(updates).toMatchObject([
      { roID: 12, storyID: "s1", status: "NOT READY", itemChannel: "A" },
      { roID: 12, storyID: "s2", status: "NOT READY", itemChannel: "" },
      { roID: 13, storyID: "background", status: "NOT READY" }
    ]);
    expect(f.save).toHaveBeenCalledOnce();
    expect(f.service.getObject("shared")).toMatchObject({ objAir: "NOTREADY", objDur: 500, objRev: 2 });
  });

  it("does not let synchronous runtime feedback replace final NOT READY", async () => {
    const f = fixture();
    f.service.onStatus(() => f.service.publishItemStatus(f.input));
    const closing = f.service.prepareForShutdown();
    expect(f.service.publishItemStatus({ ...f.input, status: "PLAY" })).toBe(false);
    for (let index = 0; index < f.sent.length; index++) {
      f.ack(f.sent[index]);
      await vi.advanceTimersByTimeAsync(20);
    }
    f.mediaAck(f.mediaSent[0]);
    await vi.advanceTimersByTimeAsync(20);
    await closing;
    expect(f.sent.map((xml) => getMosMessageBody(parseMosXml(xml), "roElementStat")?.status)).toEqual([
      "NOT READY",
      "NOT READY",
      "NOT READY"
    ]);
  });

  it("finishes within two seconds when acknowledgements do not arrive", async () => {
    const f = fixture();
    let done = false;
    const closing = f.service.prepareForShutdown().then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(1999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await closing;
    expect(f.logger.write).toHaveBeenCalledWith(
      "WARN",
      "MOS final availability updates",
      expect.objectContaining({ items: 3, objects: 1, remaining: 4 }),
      "mos"
    );
  });

  it("marks catalog objects outside active rundowns unavailable too, without publishing deleted objects", async () => {
    const f = fixture();
    const catalog = (f.service as unknown as { catalog: MosObjectCatalogService }).catalog;
    const unused = catalog.create("UNUSED", "test", 50, { objAir: "READY", objDur: 250 });
    const deleted = catalog.create("DELETED", "test");
    catalog.delete(deleted.objID, "test");
    const closing = f.service.prepareForDisconnect();
    expect(f.service.prepareForShutdown()).toBe(closing);
    await f.drain();
    await closing;
    expect(f.mediaSent.map((xml) => getMosMessageBody(parseMosXml(xml), "mosObj"))).toMatchObject([
      { objID: "shared", objAir: "NOTREADY", objDur: 500 },
      { objID: unused.objID, objAir: "NOTREADY", objDur: 250 }
    ]);
    expect(f.service.getObject(deleted.objID)?.deleted).toBe(true);
  });

  it("keeps inventory callbacks from restoring READY while disconnected and restores validated readiness on every reconnect", async () => {
    const f = fixture();
    const inventory = {
      complete: true,
      loading: false,
      frameRate: 25,
      clips: [{ name: "CLIP", commandId: "CLIP", fullPath: "CLIP", folder: "IMPORTS", online: true, duration: "00:00:10:00" }]
    };
    f.service.updateInventorySnapshot(inventory);
    const disconnect = f.service.prepareForDisconnect();
    f.service.updateInventorySnapshot(inventory);
    expect(f.service.getObject("shared")).toMatchObject({ objAir: "NOTREADY", objDur: 500, objRev: 2 });
    await f.drain();
    await disconnect;
    f.service.disconnect();
    f.service.updateInventorySnapshot(inventory);
    expect(f.service.publishItemStatus(f.input)).toBe(false);
    expect(f.service.getObject("shared")?.objAir).toBe("NOTREADY");

    f.service.connect();
    expect(f.service.getObject("shared")).toMatchObject({ objAir: "READY", objDur: 500, objRev: 3 });
    expect(f.mediaSent.some((xml) => xml.includes("<objAir>READY</objAir>"))).toBe(true);
    expect(f.service.publishItemStatus({ ...f.input, status: "CUE" })).toBe(true);

    const secondDisconnect = f.service.prepareForDisconnect();
    expect(secondDisconnect).not.toBe(disconnect);
    await f.drain();
    await secondDisconnect;
    expect(f.service.getObject("shared")).toMatchObject({ objAir: "NOTREADY", objDur: 500, objRev: 4 });
  });

  it("does not restore a saved READY badge when reconnect inventory is incomplete", async () => {
    const f = fixture();
    f.service.disconnect();
    f.service.connect();
    expect(f.service.getObject("shared")).toMatchObject({ objAir: "NOTREADY", objDur: 500 });
    expect(f.mediaSent.some((xml) => xml.includes("<objAir>READY</objAir>"))).toBe(false);
    expect(f.mediaSent.some((xml) => xml.includes("<objAir>NOTREADY</objAir>"))).toBe(true);
  });

  it("updates objects even with no writable rundown socket and still waits for media ACK", async () => {
    const f = fixture(true, false, true);
    const closing = f.service.prepareForDisconnect();
    expect(f.sent).toEqual([]);
    expect(f.mediaSent).toHaveLength(1);
    f.mediaAck(f.mediaSent[0]);
    await vi.advanceTimersByTimeAsync(20);
    await closing;
  });

  it("does not wait out the deadline after the rundown socket disappears", async () => {
    const f = fixture();
    const closing = f.service.prepareForShutdown();
    vi.mocked(f.socket.canSend).mockReturnValue(false);
    vi.mocked(f.mediaSocket.canSend).mockReturnValue(false);
    await vi.advanceTimersByTimeAsync(20);
    await closing;
    expect(f.logger.write).toHaveBeenCalledWith("WARN", "MOS final availability updates", expect.anything(), "mos");
  });

  it.each([
    [false, true],
    [true, false]
  ])("finishes immediately without a connected writable socket (%s, %s)", async (connected, writable) => {
    const f = fixture(connected, writable);
    await f.service.prepareForShutdown();
    expect(f.sent).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
