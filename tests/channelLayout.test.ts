import { describe, expect, it } from "vitest";
import { channelFitVariables } from "../src/shared/channelLayout.js";

describe("four-channel height fitting", () => {
  it("keeps chosen sizes at full height", () => {
    const vars = channelFitVariables({ "status-height": 31 }, 280);
    expect(vars["--fit-status-height"]).toBe("31px");
    expect(vars["--fit-channel-gap"]).toBe("20px");
  });
  it("compresses whitespace before shrinking text at the supported minimum window height", () => {
    const vars = channelFitVariables({ "status-height": 31, "channel-padding": 9 }, 156);
    expect(parseFloat(vars["--fit-channel-gap"])).toBeLessThan(20);
    expect(parseFloat(vars["--fit-slider-area-height"])).toBeLessThan(34);
    expect(vars["--fit-status-height"]).toBe("31px");
    expect(vars["--fit-clip-size"]).toBe("16px");
  });
  it("bounds unusually large settings instead of introducing scrolling", () => {
    const vars = channelFitVariables(
      { "status-height": 44, "clip-size": 24, "time-size": 22, "time-padding-y": 12, "button-height": 42 },
      140
    );
    expect(parseFloat(vars["--fit-status-height"])).toBeLessThan(44);
    expect(Object.values(vars).every((value) => Number.isFinite(parseFloat(value)) && parseFloat(value) >= 0)).toBe(true);
    expect(channelFitVariables({}, 0)).toEqual({});
  });
});
