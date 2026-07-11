import { describe, expect, it } from "vitest";
import { deriveMosUiState } from "../src/renderer/mosUiState.js";
import type { MosStatus } from "../src/shared/types.js";

function mosStatus(overrides: Partial<MosStatus> = {}): MosStatus {
  const endpoint = {
    state: "disconnected" as const,
    lastMessage: ""
  };

  return {
    mediaClient: { ...endpoint },
    mediaListener: { ...endpoint },
    rundownClient: { ...endpoint },
    rundownListener: { ...endpoint },
    lastReceivedType: "",
    lastRundownReceivedType: "",
    lastRundownReceivedAt: "",
    lastAck: "",
    lastError: "",
    debugLog: [],
    availableRundowns: [],
    selectedRundownId: "",
    selectedRundownSlug: "",
    rundownStories: [],
    loadingRundownId: "",
    lastRundownError: "",
    ...overrides
  };
}

describe("deriveMosUiState", () => {
  it("keeps MOS neutral until a rundown-side message is received", () => {
    const ui = deriveMosUiState(
      mosStatus({
        rundownClient: { state: "connected", lastMessage: "connected" }
      })
    );

    expect(ui).toMatchObject({
      active: true,
      label: "MOS",
      indicatorState: "disabled"
    });
  });

  it("marks MOS ok after a rundown endpoint receives parsed MOS", () => {
    const ui = deriveMosUiState(
      mosStatus({
        rundownClient: { state: "connected", lastMessage: "connected" },
        lastRundownReceivedType: "roList",
        lastRundownReceivedAt: "2026-07-11T10:00:00.000Z"
      })
    );

    expect(ui).toMatchObject({
      active: true,
      label: "MOS",
      indicatorState: "ok",
      title: "roList"
    });
  });

  it("keeps MOS error state when the service reports an error", () => {
    const ui = deriveMosUiState(
      mosStatus({
        rundownClient: { state: "connected", lastMessage: "connected" },
        lastRundownReceivedType: "heartbeat",
        lastRundownReceivedAt: "2026-07-11T10:00:00.000Z",
        lastError: "rundownClient: failed"
      })
    );

    expect(ui).toMatchObject({
      indicatorState: "error",
      hasError: true,
      title: "rundownClient: failed"
    });
  });
});
