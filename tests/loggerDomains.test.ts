import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppLogger } from "../src/main/logger.js";

vi.mock("electron", () => ({
  app: {
    getPath: () => ""
  },
  shell: {
    openPath: vi.fn(async () => "")
  }
}));

let logDir = "";

async function readLogLines(): Promise<string[]> {
  const files = await readdir(logDir);
  if (files.length === 0) {
    return [];
  }
  const content = await readFile(join(logDir, files[0]), "utf8");
  return content.trim().split("\n").filter(Boolean);
}

describe("AppLogger", () => {
  beforeEach(async () => {
    logDir = await mkdtemp(join(tmpdir(), "tria-logs-"));
  });

  afterEach(async () => {
    await rm(logDir, { recursive: true, force: true });
  });

  it("filters AMP and MOS independently and includes the log domain", async () => {
    const logger = new AppLogger();
    (logger as unknown as { logDir: string }).logDir = logDir;
    logger.setLevels({ app: "normal", amp: "off", mos: "debug" });

    await logger.write("INFO", "started");
    await logger.write("TX", "AMP raw command", undefined, "amp");
    await logger.write("RX", "MOS raw response", undefined, "mos");

    const lines = await readLogLines();
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0])).toMatchObject({ domain: "app", message: "started" });
    expect(JSON.parse(lines[1])).toMatchObject({ domain: "mos", message: "MOS raw response" });
    expect(lines.join("\n")).not.toContain("AMP raw command");
  });

  it("supports a MOS-only diagnostic log", async () => {
    const logger = new AppLogger();
    (logger as unknown as { logDir: string }).logDir = logDir;
    logger.setLevels({ app: "off", amp: "off", mos: "debug" });

    await logger.write("INFO", "application status");
    await logger.write("ERROR", "AMP socket error", undefined, "amp");
    await logger.write("RX", "MOS update XML", { rawXml: "<mos/>" }, "mos");

    const lines = await readLogLines();
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({ domain: "mos", level: "RX", message: "MOS update XML" });
  });

  it("keeps rejection diagnostics without raw XML in MOS Normal", async () => {
    const logger = new AppLogger();
    (logger as unknown as { logDir: string }).logDir = logDir;
    const data = { endpoint: "mediaClient", description: "duplicate", rawXml: "<mos/>", parsed: { mos: {} } };
    logger.setLevels({ app: "normal", amp: "normal", mos: "normal" });
    await logger.write("WARN", "MOS mosAck NACK", data, "mos");
    logger.setLevels({ app: "normal", amp: "normal", mos: "debug" });
    await logger.write("WARN", "MOS mosAck NACK", data, "mos");
    const lines = (await readLogLines()).map((line) => JSON.parse(line));
    expect(lines[0].data).toEqual({ endpoint: "mediaClient", description: "duplicate" });
    expect(lines[1].data).toEqual(data);
  });
});
