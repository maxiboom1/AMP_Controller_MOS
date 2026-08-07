import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error The production crawler is intentionally plain Node ESM.
import { mirrorPortal } from "../scripts/mirror-octopus-docs.mjs";
// @ts-expect-error The production checker is intentionally plain Node ESM.
import { checkMirror } from "../scripts/check-octopus-docs.mjs";

describe("Octopus documentation mirror", () => {
  const cleanup: Array<() => Promise<void>> = [];

  afterEach(async () => {
    await Promise.all(cleanup.splice(0).map((action) => action()));
  });

  it("crawls authenticated pages and assets, rewrites links, records failures, and stores no credentials", async () => {
    const expectedAuthorization = `Basic ${Buffer.from("portal-user:portal-secret").toString("base64")}`;
    const server = createServer((request, response) => {
      if (request.headers.authorization !== expectedAuthorization) {
        response.writeHead(401).end();
        return;
      }
      const routes: Record<string, { type: string; body: string | Buffer }> = {
        "/docs/": {
          type: "text/html",
          body: '<a href="/docs/guide/start">Start</a><link rel="stylesheet" href="/docs/assets/site.css"><a href="/docs/missing">Missing</a>'
        },
        "/docs/guide/start": { type: "text/html", body: '<img src="/docs/assets/logo.svg"><a href="https://example.com">External</a>' },
        "/docs/assets/site.css": { type: "text/css", body: 'body{background:url("/docs/assets/logo.svg")}' },
        "/docs/assets/logo.svg": { type: "image/svg+xml", body: Buffer.from("<svg></svg>") }
      };
      const route = routes[request.url ?? ""];
      if (!route) {
        response.writeHead(404).end("missing");
        return;
      }
      response.writeHead(200, { "Content-Type": route.type }).end(route.body);
    });
    await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
    cleanup.push(() => new Promise<void>((resolveClose) => server.close(() => resolveClose())));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not bind");
    const output = await mkdtemp(join(tmpdir(), "octopus-docs-"));
    cleanup.push(() => rm(output, { recursive: true, force: true }));

    const manifest = await mirrorPortal({
      sourceUrl: `http://127.0.0.1:${address.port}/docs/`,
      username: "portal-user",
      password: "portal-secret",
      outputDir: output,
      retries: 1,
      timeoutMs: 1000
    });

    expect(manifest.entries.map((entry: { route: string }) => entry.route)).toEqual(
      expect.arrayContaining(["/docs/", "/docs/guide/start", "/docs/assets/site.css", "/docs/assets/logo.svg"])
    );
    expect(manifest.failures).toEqual([expect.objectContaining({ sourceUrl: expect.stringContaining("/docs/missing"), attempts: 2 })]);
    expect(await readFile(join(output, "index.html"), "utf8")).toContain("./guide/start/index.html");
    expect(await readFile(join(output, "assets/site.css"), "utf8")).toContain("./logo.svg");
    const storedText = `${await readFile(join(output, "manifest.json"), "utf8")}\n${await readFile(join(output, "README.md"), "utf8")}`;
    expect(storedText).not.toContain("portal-user");
    expect(storedText).not.toContain("portal-secret");
    expect(storedText).not.toContain(expectedAuthorization);

    const checked = await checkMirror(output, { secrets: ["portal-secret", expectedAuthorization] });
    expect(checked.failures).toEqual([expect.stringContaining("broken local link (./missing/index.html)")]);
  });
});
