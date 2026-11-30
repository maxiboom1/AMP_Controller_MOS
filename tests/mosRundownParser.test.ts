import { describe, expect, it } from "vitest";
import { parseRundownListAll, parseRundownStories, parseRundownStorySend } from "../src/main/mos/mosRundownParser.js";
import { parseMosXml } from "../src/main/mos/mosXml.js";

describe("MOS object-only rundown parser", () => {
  it("parses empty, singleton, and multiple rundown lists", () => {
    expect(parseRundownListAll(parseMosXml("<mos><roListAll/></mos>")).rundowns).toEqual([]);
    const result = parseRundownListAll(
      parseMosXml(
        "<mos><roListAll><ro><roID>12</roID><roSlug>Evening</roSlug></ro><ro><roID>13</roID><roSlug>Late</roSlug></ro></roListAll></mos>"
      ),
      "2026-08-07T00:00:00.000Z"
    );
    expect(result.rundowns).toEqual([
      { roID: "12", roSlug: "Evening", receivedAt: "2026-08-07T00:00:00.000Z", online: true },
      { roID: "13", roSlug: "Late", receivedAt: "2026-08-07T00:00:00.000Z", online: true }
    ]);
  });

  it("makes normalized items required and does not expose custom fields", () => {
    const result = parseRundownStories(
      parseMosXml(`
        <mos><roList><roID>12</roID><roSlug>Evening</roSlug>
          <story><storyID>empty</storyID><storySlug>No object</storySlug>
            <mosExternalMetadata><mosPayload><octext_payloadStoryExtra><cols>
              <col17>A</col17><col18>LEGACY</col18>
            </cols></octext_payloadStoryExtra></mosPayload></mosExternalMetadata>
          </story>
        </roList></mos>
      `)
    );

    expect(result.stories[0]).toMatchObject({ storyID: "empty", items: [] });
    expect(result.stories[0]).not.toHaveProperty("mosVtrChannel");
    expect(result.stories[0]).not.toHaveProperty("mosClipName");
    expect(result.stories[0]).not.toHaveProperty("metadataColumns");
  });

  it("parses singleton and multiple ABSMOS items and ignores other devices", () => {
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
    expect(result.stories[1].items).toEqual([expect.objectContaining({ itemID: "i3", objID: "o3", objSlug: "CLIP_3", mosID: "ABSMOS" })]);
    expect(result.stories[1].items[0]).not.toHaveProperty("itemChannel");
  });

  it("supports nested mosObj item identity", () => {
    const result = parseRundownStories(
      parseMosXml(`
        <mos><roList><roID>12</roID><story><storyID>s</storyID>
          <item><itemID>i</itemID><mosObj><mosID>ABSMOS</mosID><objID>o</objID><objSlug>NESTED</objSlug></mosObj></item>
        </story></roList></mos>
      `)
    );
    expect(result.stories[0].items[0]).toMatchObject({ itemID: "i", objID: "o", objSlug: "NESTED" });
  });

  it("parses singleton and repeated storyBody.storyItem entries from Octopus story sends", () => {
    const singleton = parseRundownStorySend(
      parseMosXml(`
        <mos><roStorySend><roID>12</roID><storyID>s</storyID><storySlug>Story</storySlug>
          <storyBody><storyItem><itemID>i1</itemID><itemSlug>CLIP_1</itemSlug><mosID>ABSMOS</mosID><objID>o1</objID></storyItem></storyBody>
        </roStorySend></mos>
      `)
    );
    expect(singleton.story?.items).toEqual([expect.objectContaining({ itemID: "i1", objID: "o1", objSlug: "CLIP_1", mosID: "ABSMOS" })]);

    const repeated = parseRundownStorySend(
      parseMosXml(`
        <mos><roStorySend><roID>12</roID><storyID>s</storyID>
          <storyBody>
            <storyItem><itemID>i1</itemID><itemSlug>CLIP_1</itemSlug><mosID>ABSMOS</mosID><objID>o1</objID></storyItem>
            <storyItem><itemID>other</itemID><mosID>OTHER</mosID><objID>x</objID></storyItem>
            <storyItem><itemID>i2</itemID><itemSlug>CLIP_2</itemSlug><mosID>ABSMOS</mosID><objID>o2</objID></storyItem>
          </storyBody>
        </roStorySend></mos>
      `)
    );
    expect(repeated.story?.items).toEqual([
      expect.objectContaining({ itemID: "i1", objID: "o1", objSlug: "CLIP_1" }),
      expect.objectContaining({ itemID: "i2", objID: "o2", objSlug: "CLIP_2" })
    ]);
  });

  it("keeps skip filtering metadata independent of object extraction", () => {
    const result = parseRundownStories(
      parseMosXml("<mos><roList><roID>12</roID><story><storyID>s</storyID><storySlug>Opening [SKIP]</storySlug></story></roList></mos>")
    );
    expect(result.stories[0]).toMatchObject({ storySlug: "Opening", skipped: true, items: [] });
    expect(result.stories[0].raw).toMatchObject({ storySlug: "Opening [SKIP]" });
  });
});
