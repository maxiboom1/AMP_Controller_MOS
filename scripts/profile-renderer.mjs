// Uses an existing Playwright installation and Chrome; no dependency or production build changes.
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import { writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const playwrightPath = process.env.PLAYWRIGHT_MODULE;
const { chromium } = await import(playwrightPath ? pathToFileURL(playwrightPath).href : "playwright");
const server = await createServer({
  configFile: false,
  root: process.cwd(),
  server: { host: "127.0.0.1", port: 5177, strictPort: true, watch: { ignored: ["**/.tools/**"] } },
  plugins: [
    {
      name: "row-render-counters",
      enforce: "pre",
      transform(code, id) {
        if (!/src\/renderer\/components\/(InventoryPanel|RundownTable|NewsroomRundownTable)\.tsx$/.test(id.replaceAll("\\", "/"))) return;
        return code.replace(/(const (\w+Row) = memo\(function \2\([\s\S]*?\): ReactElement \{)/g, '$1\nglobalThis.__rowRender?.("$2");');
      }
    },
    react()
  ]
});
await server.listen();
const browser = await chromium.launch({ channel: "chrome", headless: true });
const results = [];
try {
  for (const clips of [150, 300, 500]) {
    const page = await browser.newPage({ viewport: { width: 1646, height: 900 } });
    page.on("pageerror", (error) => console.error(error));
    await page.goto(`http://127.0.0.1:5177/tests/performance/index.html?clips=${clips}`);
    await page.waitForSelector(".rundown-table tbody tr");
    await page.waitForTimeout(3500);
    for (const mode of ["Manual", "Newsroom"]) {
      await page.getByRole("button", { name: mode, exact: true }).click();
      await page.waitForTimeout(150);
      const result = await page.evaluate(
        async ({ clips, mode }) => {
          const p = window.__profile;
          const wait = (ms) => new Promise((done) => setTimeout(done, ms));
          const paint = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          const arrow = () => window.dispatchEvent(new KeyboardEvent("keydown", { code: "ArrowDown", bubbles: true }));
          p.inventoryEnabled = false;
          p.rows = {};
          p.longTasks = [];
          await wait(1100);
          const timecodeRows = { ...p.rows };
          p.rows = {};
          arrow();
          await paint();
          const selectionRows = { ...p.rows };
          p.rows = {};
          p.inventoryEnabled = true;
          p.changedInventories = false;
          p.inventoryPatches = 0;
          await wait(1100);
          const identicalPatches = p.inventoryPatches;
          const identicalRows = { ...p.rows };
          p.changedInventories = true;
          p.longTasks = [];
          const latency = [];
          for (let i = 0; i < 80; i++) {
            const start = performance.now();
            arrow();
            await paint();
            latency.push(performance.now() - start);
          }
          latency.sort((a, b) => a - b);
          const p95 = latency[Math.ceil(latency.length * 0.95) - 1];
          const longTasks = [...p.longTasks];
          p.inventoryEnabled = false;
          return {
            clips,
            mode,
            samples: latency.length,
            p95Ms: Math.round(p95 * 100) / 100,
            timecodeRows,
            selectionRows,
            identicalPatches,
            identicalRows,
            longTasks
          };
        },
        { clips, mode }
      );
      results.push(result);
      console.log(JSON.stringify(result));
    }
    if (clips === 500) await page.screenshot({ path: resolve(".tools/profile-500.png") });
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
await mkdir(resolve(".tools"), { recursive: true });
await writeFile(
  resolve(".tools/renderer-profile.json"),
  JSON.stringify({ at: new Date().toISOString(), browser: "Chrome headless, development React, simulated IPC", results }, null, 2)
);
const countRows = (rows) => Object.values(rows).reduce((sum, value) => sum + value, 0);
if (
  results.some(
    (row) =>
      row.p95Ms >= 50 ||
      row.longTasks.some((ms) => ms > 50) ||
      countRows(row.timecodeRows) !== 0 ||
      row.identicalPatches !== 0 ||
      countRows(row.identicalRows) !== 0 ||
      countRows(row.selectionRows) !== 2
  )
)
  process.exitCode = 1;
