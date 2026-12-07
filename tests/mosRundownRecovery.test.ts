import { describe, expect, it } from "vitest";
import { parseRundownStories } from "../src/main/mos/mosRundownParser.js";
import { rundownCreateRecoveryStories, rundownRecoveryInputs } from "../src/main/mos/mosRundownRecovery.js";
import { parseMosXml } from "../src/main/mos/mosXml.js";

describe("rundown recovery metadata", () => {
  it("uses the captured Octopus itemSlug shape and filters other devices", () => {
    const parsed = parseMosXml(`<mos><roList><roID>ro</roID><story><storyID>s</storyID><storySlug>NOT_A_CLIP</storySlug>
      <item><itemID>i</itemID><mosID>DEV</mosID><objID>original</objID><itemSlug>CLIP</itemSlug><itemChannel>D</itemChannel></item>
      <item><itemID>foreign</itemID><mosID>OTHER</mosID><objID>other</objID><itemSlug>OTHER_CLIP</itemSlug></item>
      <col18>LEGACY_CLIP</col18></story></roList></mos>`);
    const stories = parseRundownStories(parsed, "DEV").stories;
    expect(rundownRecoveryInputs(stories, "DEV")).toEqual([{ objID: "original", objSlug: "CLIP" }]);
  });

  it("takes explicit nested object metadata without importing readiness or planned duration", () => {
    const parsed = parseMosXml(`<mos><roList><roID>ro</roID><story><storyID>s</storyID><item><itemID>i</itemID>
      <itemSlug>LABEL</itemSlug><mosObj><mosID>DEV</mosID><objID>id</objID><objSlug>EXACT_CLIP</objSlug>
      <objTB>59.94</objTB><objRev>8</objRev><objType>VIDEO</objType><objAir>READY</objAir><objDur>999</objDur>
      <createdBy>editor</createdBy><created>2026-12-01T00:00:00Z</created></mosObj></item></story></roList></mos>`);
    const inputs = rundownRecoveryInputs(parseRundownStories(parsed, "DEV").stories, "DEV");
    expect(inputs).toEqual([
      { objID: "id", objSlug: "EXACT_CLIP", objTB: 59.94, objRev: 8, createdBy: "editor", created: "2026-12-01T00:00:00Z" }
    ]);
  });

  it("does not derive clip names from story titles/columns or accept unsupported object types", () => {
    const parsed = parseMosXml(`<mos><roList><roID>ro</roID><story><storyID>s</storyID><storySlug>TITLE</storySlug><col18>OLD</col18>
      <item><itemID>i</itemID><mosID>DEV</mosID><objID>empty</objID></item>
      <item><itemID>audio</itemID><mosID>DEV</mosID><objID>audio</objID><objSlug>SOUND</objSlug><objType>AUDIO</objType></item>
      <item><mosID>DEV</mosID><objID>invalid-item</objID><objSlug>CLIP</objSlug></item>
      </story><story><item><itemID>i2</itemID><mosID>DEV</mosID><objID>invalid-story</objID><objSlug>CLIP</objSlug></item></story></roList></mos>`);
    expect(rundownRecoveryInputs(parseRundownStories(parsed, "DEV").stories, "DEV")).toEqual([{ objID: "empty", objSlug: "" }]);
  });

  it("extracts story-bearing roCreate without relying on selected rundown state", () => {
    const parsed = parseMosXml(`<mos><roCreate><roID>background</roID><story><storyID>s</storyID><storyBody><storyItem>
      <itemID>i</itemID><mosID>DEV</mosID><objID>original</objID><itemSlug>CLIP</itemSlug>
      </storyItem></storyBody></story></roCreate></mos>`);
    expect(rundownRecoveryInputs(rundownCreateRecoveryStories(parsed, "DEV"), "DEV")).toEqual([{ objID: "original", objSlug: "CLIP" }]);
  });
});
