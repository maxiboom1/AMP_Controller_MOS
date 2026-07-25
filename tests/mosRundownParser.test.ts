import { describe, expect, it } from "vitest";
import { parseRundownListAll, parseRundownStories } from "../src/main/mos/mosRundownParser.js";
import { buildRoStoryReplace, parseMosXml } from "../src/main/mos/mosXml.js";
import type { MosSettings } from "../src/shared/types.js";

describe("MOS rundown parser", () => {
  it("parses empty roListAll", () => {
    const result = parseRundownListAll(parseMosXml("<mos><roListAll></roListAll></mos>"), "2026-07-09T00:00:00.000Z");

    expect(result).toMatchObject({
      isRoListAll: true,
      rundowns: []
    });
  });

  it("normalizes one roListAll rundown", () => {
    const result = parseRundownListAll(
      parseMosXml("<mos><roListAll><ro><roID>12</roID><roSlug>Evening</roSlug></ro></roListAll></mos>"),
      "2026-07-09T00:00:00.000Z"
    );

    expect(result.rundowns).toEqual([{ roID: "12", roSlug: "Evening", receivedAt: "2026-07-09T00:00:00.000Z", online: true }]);
  });

  it("normalizes multiple roListAll rundowns", () => {
    const result = parseRundownListAll(
      parseMosXml(
        "<mos><roListAll><ro><roID>12</roID><roSlug>Evening</roSlug></ro><ro><roID>13</roID><roSlug>Late</roSlug></ro></roListAll></mos>"
      ),
      "2026-07-09T00:00:00.000Z"
    );

    expect(result.rundowns.map((rundown) => rundown.roSlug)).toEqual(["Evening", "Late"]);
  });

  it("normalizes roList with no stories", () => {
    const result = parseRundownStories(parseMosXml("<mos><roList><roID>12</roID><roSlug>Evening</roSlug></roList></mos>"));

    expect(result).toMatchObject({
      isRoList: true,
      roID: "12",
      roSlug: "Evening",
      stories: []
    });
  });

  it("normalizes roList with one story and preserves raw story data", () => {
    const result = parseRundownStories(
      parseMosXml(
        "<mos><roList><roID>12</roID><roSlug>Evening</roSlug><story><storyID>abc</storyID><storySlug>WELCOME</storySlug><storyNum>1</storyNum><extra>kept</extra></story></roList></mos>"
      )
    );

    expect(result.stories).toHaveLength(1);
    expect(result.stories[0]).toMatchObject({
      storyID: "abc",
      storySlug: "WELCOME",
      storyNum: "1"
    });
    expect(result.stories[0].raw).toMatchObject({ extra: "kept" });
  });

  it("normalizes roList with multiple stories", () => {
    const result = parseRundownStories(
      parseMosXml(
        "<mos><roList><roID>12</roID><roSlug>Evening</roSlug><story><storyID>a</storyID><storySlug>A</storySlug></story><story><storyID>b</storyID><storySlug>B</storySlug></story></roList></mos>"
      )
    );

    expect(result.stories.map((story) => story.storySlug)).toEqual(["A", "B"]);
  });

  it("marks skipped stories and removes only a trailing skip marker from the display slug", () => {
    const result = parseRundownStories(
      parseMosXml(`
        <mos><roList><roID>12</roID>
          <story><storyID>a</storyID><storySlug>Opening Jingle [SKIP]</storySlug></story>
          <story><storyID>b</storyID><storySlug>[SKIP] remains in the middle</storySlug></story>
        </roList></mos>
      `)
    );

    expect(result.stories[0]).toMatchObject({ storySlug: "Opening Jingle", skipped: true });
    expect(result.stories[0].raw).toMatchObject({ storySlug: "Opening Jingle [SKIP]" });
    expect(result.stories[1]).toMatchObject({ storySlug: "[SKIP] remains in the middle", skipped: false });
  });

  it("extracts Octopus story metadata columns", () => {
    const result = parseRundownStories(
      parseMosXml(`
        <mos>
          <roList>
            <roID>12</roID>
            <roSlug>Evening</roSlug>
            <story>
              <storyID>abc</storyID>
              <storySlug>WELCOME</storySlug>
              <mosExternalMetadata>
                <mosPayload>
                  <octext_payloadStoryExtra>
                    <cols>
                      <col17 name="VTR">A</col17>
                      <col18 name="VTR ID">PATIAH noMUSIC new-</col18>
                      <col90>VTR</col90>
                    </cols>
                  </octext_payloadStoryExtra>
                </mosPayload>
              </mosExternalMetadata>
            </story>
          </roList>
        </mos>
      `)
    );

    expect(result.stories[0]).toMatchObject({
      mosVtrChannel: "A",
      mosClipName: "PATIAH noMUSIC new-",
      metadataColumns: {
        col17: "A",
        col18: "PATIAH noMUSIC new-",
        col90: "VTR"
      }
    });
  });

  it("parses singleton and multiple ABSMOS story items and ignores other devices", () => {
    const result = parseRundownStories(
      parseMosXml(`
        <mos><roList><roID>12</roID>
          <story><storyID>one</storyID>
            <item><itemID>i1</itemID><itemSlug>First</itemSlug><mosID>ABSMOS</mosID><objID>o1</objID><objSlug>CLIP_1</objSlug></item>
          </story>
          <story><storyID>two</storyID>
            <item><itemID>i2</itemID><mosID>OTHER</mosID><objID>x</objID></item>
            <item><itemID>i3</itemID><mosID>ABSMOS</mosID><objID>o3</objID><objSlug>CLIP_3</objSlug><itemChannel>C</itemChannel></item>
          </story>
        </roList></mos>
      `)
    );

    expect(result.stories[0].items).toEqual([expect.objectContaining({ itemID: "i1", objID: "o1", objSlug: "CLIP_1", mosID: "ABSMOS" })]);
    expect(result.stories[1].items).toEqual([expect.objectContaining({ itemID: "i3", objID: "o3", objSlug: "CLIP_3", itemChannel: "C" })]);
  });

  it("builds roStoryReplace channel sync with updated col17", () => {
    const settings: MosSettings = {
      enabled: true,
      mosID: "ABSMOS",
      ncsID: "OCTOPUS",
      octopusIp: "192.168.10.13",
      localHost: "192.168.10.154",
      mediaPort: 10640,
      rundownPort: 10641,
      reconnectMs: 5000,
      replyToHeartbeats: true
    };
    const rawXml = buildRoStoryReplace(
      settings,
      "12",
      {
        storyID: "s1",
        storySlug: "Story",
        storyNum: "1",
        mosVtrChannel: "A",
        mosClipName: "CLIP_ONE",
        raw: {
          storyID: "s1",
          storySlug: "Story",
          mosExternalMetadata: {
            mosPayload: {
              octext_payloadStoryExtra: {
                cols: {
                  col17: { "@_name": "VTR", "#text": "A" },
                  col18: "CLIP_ONE"
                }
              }
            }
          }
        }
      },
      "B",
      22
    );
    const parsed = parseMosXml(rawXml);

    expect(parsed).toMatchObject({
      mos: {
        messageID: 22,
        roStoryReplace: {
          roID: 12,
          storyID: "s1",
          story: {
            mosExternalMetadata: {
              mosPayload: {
                octext_payloadStoryExtra: {
                  cols: {
                    col17: {
                      "#text": "B"
                    },
                    col18: "CLIP_ONE"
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
