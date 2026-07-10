import { describe, expect, it } from "vitest";
import {
  buildHeartbeat,
  buildListMachInfo,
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
});
