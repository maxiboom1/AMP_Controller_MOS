import { describe, expect, it } from "vitest";
import {
  buildHeartbeat,
  buildListMachInfo,
  buildRoAck,
  buildRoReq,
  buildRoReqAll,
  buildRoReqStoryStatusUpdate,
  findRoID,
  getMosMessageType,
  getRoAckDetails,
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

  it("distinguishes Octopus roAck NACK responses", () => {
    expect(
      getRoAckDetails(
        parseMosXml("<mos><roAck><roID></roID><roStatus>NACK</roStatus><statusDescription>Unsupported</statusDescription></roAck></mos>")
      )
    ).toEqual({ status: "NACK", description: "Unsupported", accepted: false });
    expect(getRoAckDetails(parseMosXml("<mos><roAck><roID>12</roID></roAck></mos>"))).toEqual({
      status: "",
      description: "",
      accepted: true
    });
  });

  it("builds roReqStoryAction XML that adds missing Octopus VTR_STATUS col19", () => {
    const xml = buildRoReqStoryStatusUpdate(
      defaultSettings.mos,
      "9562509",
      {
        storyID: "10025670",
        storySlug: "333",
        storyNum: "4",
        mosVtrChannel: "A",
        mosClipName: "CLIP_ONE",
        rawStorySendXml:
          '<roStorySend><roID>9562509</roID><storyID>10025670</storyID><storySlug>333</storySlug><storyNum>4</storyNum><storyBody/><mosExternalMetadata><mosScope>story</mosScope><mosSchema>octopus://STORY/EXTRA</mosSchema><mosPayload><octext_payloadStoryExtra><cols><col17 name="Channel assignment">A</col17><col18 name="VTR ID">CLIP_ONE</col18></cols></octext_payloadStoryExtra></mosPayload></mosExternalMetadata></roStorySend>',
        raw: {
          storyID: "10025670",
          storySlug: "333",
          storyNum: "4",
          storyBody: "",
          mosExternalMetadata: {
            mosScope: "story",
            mosSchema: "octopus://STORY/EXTRA",
            mosPayload: {
              octext_payloadStoryExtra: {
                cols: {
                  col17: { "@_name": "VTR מערך", "#text": "A" },
                  col18: { "@_name": "VTR ID", "#text": "CLIP_ONE" }
                }
              }
            }
          }
        }
      },
      "READY",
      1608
    );

    const parsed = parseMosXml(xml);

    expect(parsed).toMatchObject({
      mos: {
        messageID: 1608,
        roReqStoryAction: {
          "@_operation": "UPDATE",
          "@_leaseLock": "2",
          "@_username": "octopus",
          roStorySend: {
            roID: 9562509,
            storyID: 10025670,
            storySlug: 333,
            storyNum: 4,
            storyBody: "",
            mosExternalMetadata: {
              mosPayload: {
                octext_payloadStoryExtra: {
                  cols: {
                    col17: { "#text": "A" },
                    col18: { "#text": "CLIP_ONE" },
                    col19: { "@_name": "VTR_STATUS", "#text": "READY" }
                  }
                }
              }
            }
          }
        }
      }
    });
  });

  it("builds roReqStoryAction XML that updates existing Octopus VTR_STATUS col19", () => {
    const xml = buildRoReqStoryStatusUpdate(
      defaultSettings.mos,
      "9562509",
      {
        storyID: "10025670",
        storySlug: "333",
        storyNum: "",
        mosVtrChannel: "B",
        mosClipName: "CLIP_TWO",
        mosStatus: "NOT_READY",
        rawStorySendXml:
          '<roStorySend><roID>9562509</roID><storyID>10025670</storyID><storySlug>333</storySlug><storyNum></storyNum><storyBody><p>Existing body</p></storyBody><mosExternalMetadata><mosScope>story</mosScope><mosSchema>octopus://STORY/EXTRA</mosSchema><mosPayload><octext_payloadStoryExtra><cols><col17 name="Channel assignment">B</col17><col18 name="VTR ID">CLIP_TWO</col18><col19 name="VTR_STATUS">NOT_READY</col19></cols></octext_payloadStoryExtra></mosPayload></mosExternalMetadata><mosExternalMetadata><mosScope>STORY</mosScope><mosSchema>octopus://STORY/OCTEXT</mosSchema><mosPayload><octext_storyEdDur>9000</octext_storyEdDur></mosPayload></mosExternalMetadata></roStorySend>',
        raw: {
          storyID: "10025670",
          storySlug: "333",
          storyNum: "",
          storyBody: {
            p: "Existing body"
          },
          mosExternalMetadata: [
            {
              mosScope: "story",
              mosSchema: "octopus://STORY/EXTRA",
              mosPayload: {
                octext_payloadStoryExtra: {
                  cols: {
                    col17: { "@_name": "Channel assignment", "#text": "B" },
                    col18: { "@_name": "VTR ID", "#text": "CLIP_TWO" },
                    col19: { "@_name": "VTR_STATUS", "#text": "NOT_READY" }
                  }
                }
              }
            },
            {
              mosScope: "STORY",
              mosSchema: "octopus://STORY/OCTEXT",
              mosPayload: {
                octext_storyEdDur: 9000
              }
            }
          ]
        }
      },
      "READY",
      1609
    );

    const parsed = parseMosXml(xml) as {
      mos: {
        roReqStoryAction: {
          roStorySend: {
            mosExternalMetadata: Array<{
              mosSchema: string;
              mosPayload?: { octext_payloadStoryExtra?: { cols?: Record<string, unknown> } };
            }>;
          };
        };
      };
    };
    const extra = parsed.mos.roReqStoryAction.roStorySend.mosExternalMetadata.find(
      (entry) => entry.mosSchema.toLowerCase() === "octopus://story/extra"
    );

    expect(extra?.mosPayload?.octext_payloadStoryExtra?.cols).toMatchObject({
      col17: { "#text": "B" },
      col18: { "#text": "CLIP_TWO" },
      col19: { "@_name": "VTR_STATUS", "#text": "READY" }
    });
    expect(parsed.mos.roReqStoryAction.roStorySend.mosExternalMetadata).toHaveLength(2);
  });

  it("refuses VTR status updates when a direct roStorySend was not fetched", () => {
    expect(() =>
      buildRoReqStoryStatusUpdate(
        defaultSettings.mos,
        "9562509",
        {
          storyID: "10025670",
          storySlug: "333",
          storyNum: "",
          raw: {}
        },
        "READY",
        1610
      )
    ).toThrow("full roStorySend payload");
  });

  it("preserves mixed storyBody order from direct roStorySend while updating col19", () => {
    const xml = buildRoReqStoryStatusUpdate(
      defaultSettings.mos,
      "9562509",
      {
        storyID: "10025669",
        storySlug: "TEST_MOS",
        storyNum: "",
        mosClipName: "VTR_09SHAY",
        mosStatus: "0",
        rawStorySendXml:
          '<roStorySend><roID>9562509</roID><storyID>10025669</storyID><storySlug>TEST_MOS</storySlug><storyNum></storyNum><storyBody><p><pi>VTR</pi></p><storyItem><itemID>1</itemID><itemSlug></itemSlug><objID></objID><mosID></mosID><itemEdStart>0</itemEdStart><itemTrigger>CHAINED</itemTrigger><mosExternalMetadata><mosScope>STORY</mosScope><mosSchema>octopus://ITEM/OCTEXT</mosSchema><mosPayload><octext_elemLabel>VTR</octext_elemLabel><octext_elemType>video</octext_elemType></mosPayload></mosExternalMetadata></storyItem><colf>0</colf><colb>7</colb><p><pkg><colf>0</colf><colb>7</colb>sdfsdf</pkg></p></storyBody><mosExternalMetadata><mosScope>story</mosScope><mosSchema>octopus://STORY/EXTRA</mosSchema><mosPayload><octext_payloadStoryExtra><cols><col18 name="VTR ID">VTR_09SHAY</col18><col19 name="VTR_STATUS">0</col19><col90>VTR</col90></cols></octext_payloadStoryExtra></mosPayload></mosExternalMetadata></roStorySend>',
        raw: {
          storyID: "10025669",
          storySlug: "TEST_MOS",
          storyNum: "",
          item: {
            itemID: "1",
            itemSlug: "",
            objID: "",
            mosID: "",
            itemEdStart: 0,
            itemTrigger: "CHAINED",
            mosExternalMetadata: {
              mosScope: "STORY",
              mosSchema: "octopus://ITEM/OCTEXT",
              mosPayload: {
                octext_elemLabel: "VTR",
                octext_elemType: "video"
              }
            }
          },
          mosExternalMetadata: [
            {
              mosScope: "story",
              mosSchema: "octopus://STORY/EXTRA",
              mosPayload: {
                octext_payloadStoryExtra: {
                  cols: {
                    col18: { "@_name": "VTR ID", "#text": "VTR_09SHAY" },
                    col19: { "@_name": "VTR_STATUS", "#text": "0" },
                    col90: "VTR"
                  }
                }
              }
            }
          ]
        }
      },
      "READY",
      1700
    );

    const firstParagraph = xml.indexOf("<p>");
    const storyItem = xml.indexOf("<storyItem>");
    const foreground = xml.indexOf("<colf>0</colf>", storyItem);
    const secondParagraph = xml.indexOf("<p>", foreground);

    expect(firstParagraph).toBeGreaterThan(-1);
    expect(storyItem).toBeGreaterThan(firstParagraph);
    expect(foreground).toBeGreaterThan(storyItem);
    expect(secondParagraph).toBeGreaterThan(foreground);

    expect(parseMosXml(xml)).toMatchObject({
      mos: {
        roReqStoryAction: {
          roStorySend: {
            storyBody: {
              storyItem: {
                itemID: 1,
                itemTrigger: "CHAINED",
                mosExternalMetadata: {
                  mosSchema: "octopus://ITEM/OCTEXT"
                }
              }
            },
            mosExternalMetadata: {
              mosPayload: {
                octext_payloadStoryExtra: {
                  cols: {
                    col18: { "#text": "VTR_09SHAY" },
                    col19: { "#text": "READY" },
                    col90: "VTR"
                  }
                }
              }
            }
          }
        }
      }
    });
  });
});
