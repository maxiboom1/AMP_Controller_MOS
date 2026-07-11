import { describe, expect, it } from "vitest";
import type { MosRundownStory } from "../src/shared/types.js";
import { applyRundownEvent, type MosRundownEventState } from "../src/main/mos/mosRundownEvents.js";
import { buildRoReqStoryStatusUpdate, parseMosXml } from "../src/main/mos/mosXml.js";

const baseStories: MosRundownStory[] = [
  { storyID: "a", storySlug: "A", storyNum: "1", raw: { storyID: "a", storySlug: "A" } },
  { storyID: "b", storySlug: "B", storyNum: "2", raw: { storyID: "b", storySlug: "B" } },
  { storyID: "c", storySlug: "C", storyNum: "3", raw: { storyID: "c", storySlug: "C" } }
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
    expect(result.rundownStories[1]).toMatchObject({ mosVtrChannel: "A", metadataColumns: { col17: "A" } });
  });

  it("stores direct roStorySend payloads so status updates can preserve the full story", () => {
    const rawXml = `<mos><mosID>ABSMOS</mosID><ncsID>OCTOPUS</ncsID><messageID>1681</messageID><roStorySend><roID>9562509</roID><storyID>10025669</storyID><storySlug>TEST_MOS</storySlug><storyNum></storyNum><storyBody><p><pi>VTR</pi></p><storyItem><itemID>1</itemID><itemSlug></itemSlug><objID></objID><mosID></mosID><itemEdStart>0</itemEdStart><itemTrigger>CHAINED</itemTrigger><mosExternalMetadata><mosScope>STORY</mosScope><mosSchema>octopus://ITEM/OCTEXT</mosSchema><mosPayload><octext_elemLabel>VTR</octext_elemLabel><octext_elemType>video</octext_elemType></mosPayload></mosExternalMetadata></storyItem><colf>0</colf><colb>7</colb><p><pkg><colf>0</colf><colb>7</colb>sdfsdf</pkg></p></storyBody><mosExternalMetadata><mosScope>story</mosScope><mosSchema>octopus://STORY/EXTRA</mosSchema><mosPayload><octext_payloadStoryExtra><cols><col18 name="VTR ID">VTR_09SHAY</col18><col19 name="VTR_STATUS">0</col19><col90>VTR</col90></cols></octext_payloadStoryExtra></mosPayload></mosExternalMetadata><mosExternalMetadata><mosScope>STORY</mosScope><mosSchema>octopus://STORY/OCTEXT</mosSchema><mosPayload><octext_storyEdDur>9000</octext_storyEdDur><octext_slugTotalDur>9000</octext_slugTotalDur><octext_storyPlanDur>9000</octext_storyPlanDur><octext_storyType>0</octext_storyType><octext_storyRepname></octext_storyRepname><octext_storyPresname></octext_storyPresname></mosPayload></mosExternalMetadata></roStorySend></mos>`;
    const result = applyRundownEvent(
      {
        ...state(),
        selectedRundownId: "9562509",
        rundownStories: []
      },
      "roStorySend",
      parseMosXml(rawXml),
      rawXml
    );

    expect(result.rundownStories[0]).toMatchObject({
      storyID: "10025669",
      storySlug: "TEST_MOS",
      mosClipName: "VTR_09SHAY",
      mosStatus: "0",
      rawStorySendXml: expect.stringContaining("<roStorySend>")
    });

    const updateXml = buildRoReqStoryStatusUpdate(
      {
        enabled: true,
        mosID: "ABSMOS",
        ncsID: "OCTOPUS",
        octopusIp: "192.168.10.13",
        localHost: "192.168.10.154",
        mediaPort: 10640,
        rundownPort: 10641,
        reconnectMs: 5000,
        replyToHeartbeats: true
      },
      "9562509",
      result.rundownStories[0],
      "READY",
      1682
    );
    const parsed = parseMosXml(updateXml) as {
      mos: {
        roReqStoryAction: {
          roStorySend: {
            storyBody: unknown;
            mosExternalMetadata: Array<{
              mosSchema: string;
              mosPayload?: { octext_payloadStoryExtra?: { cols?: Record<string, unknown> } };
            }>;
          };
        };
      };
    };

    const extra = parsed.mos.roReqStoryAction.roStorySend.mosExternalMetadata.find(
      (metadata) => metadata.mosSchema.toLowerCase() === "octopus://story/extra"
    );

    expect(parsed.mos.roReqStoryAction.roStorySend.storyBody).toMatchObject({
      storyItem: {
        itemTrigger: "CHAINED"
      }
    });
    expect(extra?.mosPayload?.octext_payloadStoryExtra?.cols).toMatchObject({
      col18: { "#text": "VTR_09SHAY" },
      col19: { "@_name": "VTR_STATUS", "#text": "READY" },
      col90: "VTR"
    });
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
    expect(result.rundownStories[1]).toMatchObject({ storySlug: "bbb", mosVtrChannel: "B" });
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
