// Uses an existing Playwright installation and Chrome; runs actual row components with a controlled clock.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : "playwright");
const server = await createServer({
  configFile: false,
  root: process.cwd(),
  server: { host: "127.0.0.1", port: 5181, strictPort: true, watch: null },
  plugins: [react()]
});
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto("http://127.0.0.1:5181/tests/loop-display/index.html");
  await page.waitForSelector("#manual .loop-toggle");
  await page.clock.install();
  await page.clock.pauseAt(new Date());
  const render = (value) => page.evaluate((input) => window.loopFixture.render(input), value);
  const advance = (ms) => page.clock.runFor(ms);
  const feedback = (repeatMode, loopPending = false, loopTarget = null) => ({
    repeatMode,
    loopPending,
    loopTarget,
    loopSource: repeatMode === null ? "unknown" : "opengear"
  });
  const inline = async (on, pending = false, unknown = false) => {
    for (const mode of ["manual", "newsroom"]) {
      const value = await page.locator(`#${mode} .loop-toggle`).evaluate((button) => ({
        on: button.getAttribute("aria-pressed") === "true",
        pending: button.getAttribute("aria-busy") === "true",
        unknown: button.classList.contains("unknown")
      }));
      assert.deepEqual(value, { on, pending, unknown }, mode);
      assert.equal(
        await page.locator(`#${mode} .loop-toggle`).evaluate((button) => {
          const style = getComputedStyle(button);
          return style.outlineColor === "rgb(216, 168, 68)" && style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0;
        }),
        false,
        `${mode} must not show a yellow pending border`
      );
    }
  };

  await render({ preference: true });
  await inline(true); // Idle preferences stay immediate.
  await render({ preference: true, feedback: feedback(null, true, true) });
  assert.equal(await page.locator("#player .loop-toggle").evaluate((button) => getComputedStyle(button).outlineColor), "rgb(216, 168, 68)");
  await advance(700);
  await inline(true, true); // Hold through cue's unknown/intermediate reports.
  await render({ preference: true, feedback: feedback(0, true, true) });
  await advance(700);
  await inline(true, true);
  await render({ preference: true, feedback: feedback(1) });
  await advance(600);
  await inline(true);

  await render({ preference: false, feedback: feedback(0) });
  await advance(600);
  await inline(false);
  await page.evaluate(() => {
    window.loopTransitions = [];
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.oldValue !== record.target.getAttribute("aria-pressed"))
          window.loopTransitions.push(record.target.closest("#manual, #newsroom, #player").id);
      }
    }).observe(document.getElementById("root"), {
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-pressed"],
      attributeOldValue: true
    });
  });
  await render({ preference: false, feedback: feedback(1) });
  assert.equal(await page.locator("#player .loop-toggle").getAttribute("aria-pressed"), "true");
  await advance(200);
  await render({ preference: false, feedback: feedback(0) });
  await advance(200);
  await render({ preference: false, feedback: feedback(1) });
  await advance(300);
  await render({ preference: false, feedback: feedback(1) }); // Identical reports cannot restart the deadline.
  await advance(299);
  await inline(false);
  await advance(1);
  await inline(true);
  const transitions = await page.evaluate(() => window.loopTransitions.filter((id) => id !== "player"));
  assert.deepEqual(transitions.sort(), ["manual", "newsroom"]);

  await render({ preference: false, feedback: feedback(0) });
  await page.locator("#manual .loop-toggle").evaluate((button) => button.click());
  await page.locator("#newsroom .loop-toggle").evaluate((button) => button.click());
  assert.deepEqual(await page.evaluate(() => window.loopFixture.commands.splice(0)), [
    { kind: "Manual", enabled: true },
    { kind: "Newsroom", enabled: true }
  ]); // Buttons use live Off feedback even while the display still says On.
  await render({ preference: false, feedback: feedback(0, true, true) });
  await page.locator("#manual .loop-toggle").evaluate((button) => button.click());
  assert.deepEqual(await page.evaluate(() => window.loopFixture.commands.splice(0)), [{ kind: "Manual", enabled: false }]);
  await advance(2000);
  await inline(true, true);
  await render({ preference: false, feedback: feedback(null) }); // Failed confirmation must eventually show unknown.
  await advance(600);
  await inline(false, false, true);

  await render({ preference: false, feedback: feedback(3) });
  await advance(600);
  await inline(true);
  assert.match(await page.locator("#manual .loop-toggle").getAttribute("title"), /Ping-Pong/);
  await render({ preference: false, feedback: feedback(0) });
  await advance(200);
  await render({ preference: false }); // Eject returns to the preference and cancels the old timer.
  await inline(false);
  await advance(700);
  await inline(false);
  for (const identity of [{ clip: "OTHER" }, { clip: "OTHER", channel: "B" }]) {
    await render({ preference: false, feedback: feedback(1) });
    await advance(200);
    await render({ preference: false, feedback: feedback(0), ...identity });
    await inline(false);
    await advance(700);
    await inline(false);
  }
  await render({ preference: false, feedback: feedback(1) });
  await advance(200);
  await render({ preference: false, hidden: true });
  await advance(700);
  await render({ preference: false });
  await inline(false);
  await page.locator("#manual .loop-toggle").focus();
  assert.equal(await page.locator("#manual .loop-toggle").evaluate((button) => getComputedStyle(button).outlineColor), "rgb(49, 206, 138)");
  assert.deepEqual(errors, []);
  await page.screenshot({ path: ".tools/mos-object-ui.png", fullPage: true });
  console.log(
    "Loop display passed: settled feedback, no inline pending border, player pending and keyboard focus retained, live click targets, unknown timeout, repeat modes and timer cancellation."
  );
} finally {
  await browser?.close();
  await server.close();
}
