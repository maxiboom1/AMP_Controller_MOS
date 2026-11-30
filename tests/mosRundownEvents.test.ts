import { describe, expect, it } from "vitest";
import type { MosRundownStory } from "../src/shared/types.js";
import { applyRundownEvent, type MosRundownEventState } from "../src/main/mos/mosRundownEvents.js";
import { parseMosXml } from "../src/main/mos/mosXml.js";

const baseStories: MosRundownStory[] = [
  { storyID: "a", storySlug: "A", storyNum: "1", skipped: false, items: [], raw: { storyID: "a", storySlug: "A" } },
  { storyID: "b", storySlug: "B", storyNum: "2", skipped: false, items: [], raw: { storyID: "b", storySlug: "B" } },
  { storyID: "c", storySlug: "C", storyNum: "3", skipped: false, items: [], raw: { storyID: "c", storySlug: "C" } }
];

function state(): MosRundownEventState {
  return {
    availableRundowns: [{ roID: "12", roSlug: "Evening", receivedAt: "2026-07-10T00:00:00.000Z", online: true }],
    selectedRundownId: "12",
    selectedRundownSlug: "Evening",
    rundownStories: baseStories,
    loadingRundownId: ""
  };
}

describe("MOS rundown event updates", () => {
  it.each(["roStorySend", "roStoryReplace", "roStoryInsert", "roStoryAppend", "roElementAction INSERT", "roElementAction REPLACE"])(
    "preserves DEV items and excludes production items in %s",
    (event) => {
      const [type, operation] = event.split(" ");
      const story = `<story><storyID>a</storyID><storySlug>DEV edit</storySlug><storyBody>
        <storyItem><itemID>dev</itemID><mosID>dev</mosID><objID>o1</objID></storyItem>
        <storyItem><itemID>other</itemID><mosID>ABSMOS</mosID><objID>o2</objID></storyItem>
      </storyBody></story>`;
      const body = operation ? `<element_source>${story}</element_source>` : story;
      const result = applyRundownEvent(
        state(),
        type,
        parseMosXml(`<mos><${type}${operation ? ` operation="${operation}"` : ""}><roID>12</roID>${body}</${type}></mos>`),
        undefined,
        "DEV"
      );
      expect(result.applied).toBe(true);
      expect(result.rundownStories.find((story) => story.storyID === "a")?.items).toEqual([
        expect.objectContaining({ itemID: "dev", mosID: "dev", objID: "o1" })
      ]);
    }
  );

  it("updates a selected rundown slug from roMetadataReplace", () => {
    const result = applyRundownEvent(
      state(),
      "roMetadataReplace",
      parseMosXml("<mos><roMetadataReplace><roID>12</roID><roSlug>Late News</roSlug></roMetadataReplace></mos>")
    );

    expect(result.selectedRundownSlug).toBe("Late News");
    expect(result.availableRundowns[0].roSlug).toBe("Late News");
  });

  it("marks the selected rundown offline when Octopus deactivates it", () => {
    const result = applyRundownEvent(state(), "roDelete", parseMosXml("<mos><roDelete><roID>12</roID></roDelete></mos>"));

    expect(result.selectedRundownId).toBe("12");
    expect(result.rundownStories).toEqual(baseStories);
    expect(result.availableRundowns).toMatchObject([{ roID: "12", roSlug: "Evening", online: false }]);
  });

  it("reactivates an offline rundown when Octopus creates it again", () => {
    const offline = applyRundownEvent(state(), "roDelete", parseMosXml("<mos><roDelete><roID>12</roID></roDelete></mos>"));
    const result = applyRundownEvent(
      offline,
      "roCreate",
      parseMosXml("<mos><roCreate><roID>12</roID><roSlug>Evening</roSlug></roCreate></mos>")
    );

    expect(result.availableRundowns).toMatchObject([{ roID: "12", roSlug: "Evening", online: true }]);
  });

  it("inserts a new story before the target story", () => {
    const result = applyRundownEvent(
      state(),
      "roElementAction",
      parseMosXml(
        '<mos><roElementAction operation="INSERT"><roID>12</roID><element_target><storyID>b</storyID></element_target><element_source><story><storyID>x</storyID><storySlug>X</storySlug><storyNum>9</storyNum></story></element_source></roElementAction></mos>'
      )
    );

    expect(result.rundownStories.map((story) => story.storyID)).toEqual(["a", "x", "b", "c"]);
  });

  it("replaces a story in place when its slug changes", () => {
    const result = applyRundownEvent(
      state(),
      "roElementAction",
      parseMosXml(
        '<mos><roElementAction operation="REPLACE"><roID>12</roID><element_target><storyID>b</storyID></element_target><element_source><story><storyID>b</storyID><storySlug>B UPDATED</storySlug><storyNum>2</storyNum></story></element_source></roElementAction></mos>'
      )
    );

    expect(result.rundownStories.map((story) => story.storySlug)).toEqual(["A", "B UPDATED", "C"]);
  });

  it("moves a story before its target story", () => {
    const result = applyRundownEvent(
      state(),
      "roElementAction",
      parseMosXml(
        '<mos><roElementAction operation="MOVE"><roID>12</roID><element_target><storyID>a</storyID></element_target><element_source><storyID>c</storyID></element_source></roElementAction></mos>'
      )
    );

    expect(result.rundownStories.map((story) => story.storyID)).toEqual(["c", "a", "b"]);
  });

  it("deletes a story from the selected rundown", () => {
    const result = applyRundownEvent(
      state(),
      "roElementAction",
      parseMosXml(
        '<mos><roElementAction operation="DELETE"><roID>12</roID><element_source><storyID>b</storyID></element_source></roElementAction></mos>'
      )
    );

    expect(result.rundownStories.map((story) => story.storyID)).toEqual(["a", "c"]);
  });

  it("ignores story events for unselected rundowns", () => {
    const result = applyRundownEvent(
      state(),
      "roElementAction",
      parseMosXml(
        '<mos><roElementAction operation="DELETE"><roID>99</roID><element_source><storyID>b</storyID></element_source></roElementAction></mos>'
      )
    );

    expect(result.applied).toBe(false);
    expect(result.rundownStories.map((story) => story.storyID)).toEqual(["a", "b", "c"]);
  });

  it("replaces a story from Octopus roStoryReplace", () => {
    const result = applyRundownEvent(
      state(),
      "roStoryReplace",
      parseMosXml(`
        <mos>
          <roStoryReplace>
            <roID>12</roID>
            <storyID>b</storyID>
            <story>
              <storyID>b</storyID>
              <storySlug>333</storySlug>
              <storyNum></storyNum>
              <mosExternalMetadata>
                <mosPayload>
                  <octext_payloadStoryExtra>
                    <cols>
                      <col17 name="VTR">A</col17>
                    </cols>
                  </octext_payloadStoryExtra>
                </mosPayload>
              </mosExternalMetadata>
            </story>
          </roStoryReplace>
        </mos>
      `)
    );

    expect(result.rundownStories.map((story) => story.storySlug)).toEqual(["A", "333", "C"]);
    expect(result.rundownStories[1]).toMatchObject({ items: [] });
    expect(result.rundownStories[1]).not.toHaveProperty("mosVtrChannel");
  });

  it("updates a story from the direct roStorySend shape used by Octopus", () => {
    const result = applyRundownEvent(
      state(),
      "roStorySend",
      parseMosXml(
        "<mos><roStorySend><roID>12</roID><storyID>b</storyID><storySlug>B RENAMED</storySlug><storyNum>8</storyNum></roStorySend></mos>"
      )
    );

    expect(result.rundownStories[1]).toMatchObject({ storyID: "b", storySlug: "B RENAMED", storyNum: "8" });
    expect(result.rundownStories[1].raw).not.toHaveProperty("roID");
  });

  it("retains compatibility with nested roStorySend stories", () => {
    const result = applyRundownEvent(
      state(),
      "roStorySend",
      parseMosXml(
        "<mos><roStorySend><roID>12</roID><story><storyID>b</storyID><storySlug>B NESTED</storySlug><storyNum>9</storyNum></story></roStorySend></mos>"
      )
    );

    expect(result.rundownStories[1]).toMatchObject({ storySlug: "B NESTED", storyNum: "9" });
  });

  it("keeps an edited MOS story populated across the Octopus replace and story-send sequence", () => {
    const replaced = applyRundownEvent(
      state(),
      "roStoryReplace",
      parseMosXml(`
        <mos><roStoryReplace><roID>12</roID><storyID>b</storyID><story>
          <storyID>b</storyID><storySlug>B</storySlug>
          <item><itemID>4</itemID><itemSlug>test-clip</itemSlug><objID>ABSMOS-object</objID><mosID>ABSMOS</mosID></item>
        </story></roStoryReplace></mos>
      `)
    );
    const result = applyRundownEvent(
      replaced,
      "roStorySend",
      parseMosXml(`
        <mos><roStorySend><roID>12</roID><storyID>b</storyID><storySlug>B</storySlug>
          <storyBody><p><pi>VTR</pi></p><storyItem>
            <itemID>4</itemID><itemSlug>test-clip</itemSlug><objID>ABSMOS-object</objID><mosID>ABSMOS</mosID>
          </storyItem></storyBody>
        </roStorySend></mos>
      `)
    );

    expect(result.rundownStories.map((story) => story.storyID)).toEqual(["a", "b", "c"]);
    expect(result.rundownStories[1].items).toEqual([
      expect.objectContaining({ itemID: "4", objID: "ABSMOS-object", objSlug: "test-clip" })
    ]);
  });

  it("preserves existing MOS items when a partial story send omits item data", () => {
    const withObject: MosRundownEventState = {
      ...state(),
      rundownStories: baseStories.map((story) =>
        story.storyID === "b"
          ? {
              ...story,
              items: [
                {
                  itemID: "4",
                  itemSlug: "test-clip",
                  objID: "ABSMOS-object",
                  objSlug: "test-clip",
                  mosID: "ABSMOS",
                  raw: {}
                }
              ]
            }
          : story
      )
    };
    const result = applyRundownEvent(
      withObject,
      "roStorySend",
      parseMosXml("<mos><roStorySend><roID>12</roID><storyID>b</storyID><storySlug>B UPDATED</storySlug></roStorySend></mos>")
    );

    expect(result.rundownStories[1]).toMatchObject({ storySlug: "B UPDATED" });
    expect(result.rundownStories[1].items).toEqual(withObject.rundownStories[1].items);
  });

  it("moves a story from Octopus roStoryMove repeated storyID values", () => {
    const result = applyRundownEvent(
      state(),
      "roStoryMove",
      parseMosXml("<mos><roStoryMove><roID>12</roID><storyID>c</storyID><storyID>a</storyID></roStoryMove></mos>")
    );

    expect(result.rundownStories.map((story) => story.storyID)).toEqual(["c", "a", "b"]);
  });

  it("inserts a story from Octopus roStoryInsert before the target story", () => {
    const result = applyRundownEvent(
      state(),
      "roStoryInsert",
      parseMosXml(`
        <mos>
          <roStoryInsert>
            <roID>12</roID>
            <storyID>b</storyID>
            <story>
              <storyID>x</storyID>
              <storySlug>bbb</storySlug>
              <storyNum></storyNum>
              <mosExternalMetadata>
                <mosPayload>
                  <octext_payloadStoryExtra>
                    <cols>
                      <col17 name="VTR">B</col17>
                      <col90>VTR</col90>
                    </cols>
                  </octext_payloadStoryExtra>
                </mosPayload>
              </mosExternalMetadata>
            </story>
          </roStoryInsert>
        </mos>
      `)
    );

    expect(result.rundownStories.map((story) => story.storyID)).toEqual(["a", "x", "b", "c"]);
    expect(result.rundownStories[1]).toMatchObject({ storySlug: "bbb", items: [] });
  });

  it("deletes a story from Octopus roStoryDelete", () => {
    const result = applyRundownEvent(
      state(),
      "roStoryDelete",
      parseMosXml("<mos><roStoryDelete><roID>12</roID><storyID>b</storyID></roStoryDelete></mos>")
    );

    expect(result.rundownStories.map((story) => story.storyID)).toEqual(["a", "c"]);
  });
});
