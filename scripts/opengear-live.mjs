// Read-only development probe. It never connects AMP or sends transport commands.
import { createServer } from "vite";
import { createInterface } from "node:readline";
import { appendFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const host = process.argv[2] || "192.168.10.42";
const debug = process.argv.includes("--debug");
const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null, hmr: false }, appType: "custom" });
const { OpenGearClient } = await server.ssrLoadModule("/src/main/opengear/client.ts");
const file = resolve(".tools/opengear-live.jsonl");
await mkdir(resolve(".tools"), { recursive: true });
let writing = Promise.resolve();
const record = (entry, show = true) => {
  const line = JSON.stringify({ at: new Date().toISOString(), ...entry });
  if (show) console.log(line);
  writing = writing.then(() => appendFile(file, `${line}\n`, "utf8"));
};
const logger = { isDebug: debug, write: async (level, event, data) => record({ level, event, data }, level !== "RX" && level !== "TX") };
const client = new OpenGearClient(logger);
let previous = null;
client.on("inventory", (paths) => {
  const current = new Set(paths.filter((path) => path.startsWith("IMPORTS\\")));
  record({
    event: "probe.inventory",
    count: current.size,
    initial: !previous,
    added: previous ? [...current].filter((path) => !previous.has(path)) : [],
    removed: previous ? [...previous].filter((path) => !current.has(path)) : []
  });
  previous = current;
});
client.on("status", (status) => record({ event: "probe.status", ...status }));
client.connect(host);
const input = createInterface({ input: process.stdin });
let closed = false;
const finish = async () => {
  if (closed) return;
  closed = true;
  clearTimeout(deadline);
  client.disconnect();
  input.close();
  await writing;
  await server.close();
};
input.on("line", (line) => {
  if (line.trim() === "refresh") client.requestInventory();
  if (line.trim() === "reconnect") client.connect(host);
  if (line.trim() === "stop") void finish();
});
input.on("close", () => {
  void finish();
});
const deadline = setTimeout(
  () => {
    void finish();
  },
  15 * 60 * 1000
);
process.once("SIGINT", () => {
  void finish();
});
console.log(`Read-only probe; commands: refresh, reconnect, stop. Raw capture: ${file} (debug=${debug}).`);
