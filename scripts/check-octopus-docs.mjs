import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

export async function checkMirror(rootDirectory, options = {}) {
  const root = resolve(rootDirectory);
  const manifest = JSON.parse(await readFile(resolve(root, "manifest.json"), "utf8"));
  const failures = [];
  const known = new Set(manifest.entries.map((entry) => entry.localPath.replaceAll("\\", "/")));
  known.add("manifest.json");
  known.add("INDEX.md");
  known.add("README.md");

  for (const entry of manifest.entries) {
    const file = resolve(root, entry.localPath);
    assertInside(root, file);
    try {
      const body = await readFile(file);
      const hash = createHash("sha256").update(body).digest("hex");
      if (hash !== entry.sha256 || body.length !== entry.size) {
        failures.push(`${entry.localPath}: manifest hash or size mismatch`);
      }
      const text = /(?:html?|css)$/i.test(entry.localPath) ? body.toString("utf8") : "";
      if (containsSecret(text, options.secrets ?? [])) {
        failures.push(`${entry.localPath}: possible credential leak`);
      }
      for (const link of localLinks(text)) {
        const target = resolve(dirname(file), link);
        if (!target.startsWith(`${root}${sep}`) && target !== root) {
          failures.push(`${entry.localPath}: link escapes mirror (${link})`);
          continue;
        }
        try {
          await stat(target);
        } catch {
          failures.push(`${entry.localPath}: broken local link (${link})`);
        }
      }
    } catch (error) {
      failures.push(`${entry.localPath}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const manifestText = JSON.stringify(manifest);
  if (containsSecret(manifestText, options.secrets ?? [])) {
    failures.push("manifest.json: possible credential leak");
  }
  return { checked: known.size, failures };
}

function localLinks(text) {
  const links = [];
  const pattern = /(?:href|src)\s*=\s*["']([^"']+)["']|url\(\s*["']?([^)'"\s]+)["']?\s*\)/gi;
  for (const match of text.matchAll(pattern)) {
    let value = (match[1] || match[2] || "").split("#")[0].split("?")[0];
    if (!value || /^(?:[a-z][a-z0-9+.-]*:|#)/i.test(value)) {
      continue;
    }
    value = decodeURIComponent(value);
    links.push(value);
  }
  return links;
}

function containsSecret(text, secrets) {
  return secrets.some((secret) => typeof secret === "string" && secret.length >= 6 && text.includes(secret));
}

function assertInside(root, candidate) {
  if (candidate !== root && !candidate.startsWith(`${root}${sep}`)) {
    throw new Error(`Path escapes mirror: ${candidate}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const user = process.env.OCTOPUS_DOCS_USER || "";
  const password = process.env.OCTOPUS_DOCS_PASSWORD || "";
  const basicHeader = user && password ? `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}` : "";
  const result = await checkMirror(resolve("docs/octopus-portal"), { secrets: [password, basicHeader] });
  process.stdout.write(`Checked ${result.checked} mirror files.\n`);
  if (result.failures.length > 0) {
    process.stderr.write(`${result.failures.join("\n")}\n`);
    process.exitCode = 1;
  }
}
