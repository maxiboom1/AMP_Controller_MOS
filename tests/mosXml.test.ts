import { describe, expect, it } from "vitest";
import {
  buildHeartbeat,
  buildListMachInfo,
  buildMosAck,
  buildMosListAll,
  buildMosObj,
  buildRoElementStat,
  buildRoAck,
  buildRoReq,
  buildRoReqAll,
  findRoID,
  getMosMessageType,
  parseMosXml
} from "../src/main/mos/mosXml.js";
import { defaultSettings } from "../src/main/storage.js";

describe("MOS XML helpers", () => {
  it("preserves XML attributes with @_ prefix", () => {
    const parsed = parseMosXml(`<mos><roElementAction operation="INSERT"><roID>5PM</roID></roElementAction></mos>`);

    expect(parsed).toMatchObject({
      mos: {
        roElementAction: {
          "@_operation": "INSERT",
          roID: "5PM"
        }
      }
    });
    expect(getMosMessageType(parsed)).toBe("roElementAction");
  });

  it("builds heartbeat XML", () => {
    const xml = buildHeartbeat(defaultSettings.mos);

    expect(xml).toContain("<mosID>ABSMOS</mosID>");
    expect(xml).toContain("<ncsID>OCTOPUS</ncsID>");
    expect(xml).toContain("<heartbeat>");
  });

  it("builds listMachInfo XML", () => {
    const xml = buildListMachInfo(defaultSettings.mos);

    expect(xml).toContain("<mosID>ABSMOS</mosID>");
    expect(xml).toContain("<ncsID>OCTOPUS</ncsID>");
    expect(xml).toContain("<listMachInfo>");
  });

  it("builds roAck XML", () => {
    const xml = buildRoAck(defaultSettings.mos, "8208105", 42);

    expect(xml).toContain("<mosID>ABSMOS</mosID>");
    expect(xml).toContain("<ncsID>OCTOPUS</ncsID>");
    expect(xml).toContain("<messageID>42</messageID>");
    expect(xml).toContain("<roID>8208105</roID>");
  });

  it("builds roReqAll XML", () => {
    const xml = buildRoReqAll(defaultSettings.mos, 43);

    expect(xml).toContain("<mosID>ABSMOS</mosID>");
    expect(xml).toContain("<ncsID>OCTOPUS</ncsID>");
    expect(xml).toContain("<messageID>43</messageID>");
    expect(xml).toContain("<roReqAll/>");
  });

  it("builds roReq XML", () => {
    const xml = buildRoReq(defaultSettings.mos, "RUN<1>", 44);

    expect(xml).toContain("<mosID>ABSMOS</mosID>");
    expect(xml).toContain("<ncsID>OCTOPUS</ncsID>");
    expect(xml).toContain("<messageID>44</messageID>");
    expect(xml).toContain("<roReq>");
    expect(xml).toContain("<roID>RUN&lt;1&gt;</roID>");
  });

  it("finds direct and nested roID values", () => {
    expect(findRoID(parseMosXml("<mos><roCreate><roID>123</roID></roCreate></mos>"))).toBe("123");
    expect(
      findRoID(
        parseMosXml(
          "<mos><roElementAction><element_source><story><storyID>abc</storyID></story></element_source><roID>456</roID></roElementAction></mos>"
        )
      )
    ).toBe("456");
  });

  it("returns null when no roID exists", () => {
    expect(findRoID(parseMosXml("<mos><heartbeat/></mos>"))).toBeNull();
  });

  it("builds escaped object ACK, object updates, and Content Sync", () => {
    const object = {
      objID: "ABSMOS-1",
      objSlug: "A&B <CLIP>",
      objType: "VIDEO" as const,
      objTB: 50,
      objRev: 2,
      objDur: 250,
      objAir: "READY" as const,
      status: "UPDATED" as const,
      createdBy: "user",
      created: "2026-07-25T00:00:00.000Z",
      changedBy: "user",
      changed: "2026-07-25T00:00:01.000Z",
      deleted: false
    };
    const ack = buildMosAck(defaultSettings.mos, 10, false, "duplicate A&B");
    const update = buildMosObj(defaultSettings.mos, object, 11);
    const list = buildMosListAll(defaultSettings.mos, [object], 12);

    expect(ack).toContain("<status>NACK</status>");
    expect(ack).toContain("duplicate A&amp;B");
    expect(update).toContain("<objAir>READY</objAir>");
    expect(update).toContain("<objSlug>A&amp;B &lt;CLIP&gt;</objSlug>");
    expect(list).toContain("<mosListAll>");
    expect(list).toContain("<objID>ABSMOS-1</objID>");
  });

  it("builds item-level readiness and channel statuses", () => {
    const xml = buildRoElementStat(
      defaultSettings.mos,
      { roID: "r", storyID: "s", itemID: "i", objID: "o", status: "READY", itemChannel: "D" },
      99
    );
    const parsed = parseMosXml(xml);
    expect(parsed).toMatchObject({
      mos: {
        messageID: 99,
        roElementStat: {
          "@_element": "ITEM",
          roID: "r",
          storyID: "s",
          itemID: "i",
          objID: "o",
          itemChannel: "D",
          status: "READY"
        }
      }
    });
  });

  it("builds an explicit empty itemChannel when the controller assignment is cleared", () => {
    const xml = buildRoElementStat(
      defaultSettings.mos,
      { roID: "r", storyID: "s", itemID: "i", objID: "o", status: "READY", itemChannel: null },
      100
    );

    expect(xml).toMatch(/<itemChannel(?:\s*\/|><\/itemChannel)>/);
    expect(parseMosXml(xml)).toMatchObject({
      mos: { roElementStat: { itemChannel: "", status: "READY" } }
    });
  });
});
