import { createHash } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, extname, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const TEXT_TYPES = new Set(["text/html", "text/css", "text/javascript", "application/javascript", "application/json"]);
const REFERENCE_PATTERN = /(?:href|src)\s*=\s*["']([^"']+)["']|url\(\s*["']?([^)'"\s]+)|(?:https?:\/\/[^\s"'<>]+|\/docs\/[^\s"'<>)}\]]*)/gi;

export async function mirrorPortal(options) {
  const source = portalRoot(options.sourceUrl);
  const outputDir = resolve(options.outputDir);
  const concurrency = Math.max(1, Math.min(12, options.concurrency ?? 6));
  const retries = Math.max(0, Math.min(5, options.retries ?? 3));
  const fetchImpl = options.fetchImpl ?? fetch;
  const authorization = `Basic ${Buffer.from(`${options.username}:${options.password}`).toString("base64")}`;
  const queue = [source.href];
  const queued = new Set(queue);
  const entries = new Map();
  const failures = [];

  await rm(outputDir, { recursive: true, force: true });
  await mkdir(outputDir, { recursive: true });

  let cursor = 0;
  while (cursor < queue.length) {
    const batch = queue.slice(cursor, cursor + concurrency);
    cursor += batch.length;
    const results = await Promise.all(
      batch.map((url) => downloadWithRetry(url, { authorization, fetchImpl, retries, timeoutMs: options.timeoutMs ?? 15_000 }))
    );
    for (const result of results) {
      if (!result.ok) {
        failures.push({ sourceUrl: result.url, error: result.error, attempts: result.attempts });
        continue;
      }
      const entry = {
        sourceUrl: result.url,
        contentType: result.contentType,
        body: result.body,
        localPath: localPathFor(new URL(result.url), source, result.contentType)
      };
      entries.set(result.url, entry);
      if (isText(entry.contentType, entry.localPath)) {
        const text = entry.body.toString("utf8");
        for (const discovered of discoverUrls(text, new URL(result.url), source)) {
          if (!queued.has(discovered)) {
            queued.add(discovered);
            queue.push(discovered);
          }
        }
      }
    }
  }

  const manifestEntries = [];
  for (const entry of [...entries.values()].sort((a, b) => a.localPath.localeCompare(b.localPath))) {
    const outputPath = resolve(outputDir, entry.localPath);
    assertInside(outputDir, outputPath);
    await mkdir(dirname(outputPath), { recursive: true });
    const body = isRewritable(entry.contentType, entry.localPath)
      ? Buffer.from(rewriteInternalLinks(entry.body.toString("utf8"), entry, entries, source), "utf8")
      : entry.body;
    await writeFile(outputPath, body);
    manifestEntries.push({
      sourceUrl: entry.sourceUrl,
      route: new URL(entry.sourceUrl).pathname,
      localPath: entry.localPath.replaceAll("\\", "/"),
      contentType: entry.contentType,
      size: body.length,
      sha256: createHash("sha256").update(body).digest("hex")
    });
  }

  const capturedAt = new Date().toISOString();
  const manifest = {
    schemaVersion: 1,
    sourceUrl: source.href,
    capturedAt,
    discovered: queued.size,
    downloaded: manifestEntries.length,
    entries: manifestEntries,
    failures
  };
  await writeFile(resolve(outputDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  await writeFile(resolve(outputDir, "INDEX.md"), buildIndex(manifest), "utf8");
  await writeFile(resolve(outputDir, "README.md"), mirrorReadme(source.href), "utf8");
  return manifest;
}

export function discoverUrls(text, pageUrl, sourceRoot) {
  const urls = new Set();
  for (const match of text.matchAll(REFERENCE_PATTERN)) {
    const value = cleanReference(match[1] || match[2] || match[0]);
    const normalized = normalizeScopedUrl(value, pageUrl, sourceRoot);
    if (normalized) {
      urls.add(normalized);
    }
  }
  return urls;
}

export function rewriteInternalLinks(text, entry, entries, sourceRoot) {
  const replace = (value) => {
    const fragment = value.includes("#") ? `#${value.split("#").slice(1).join("#")}` : "";
    const normalized = normalizeScopedUrl(value, new URL(entry.sourceUrl), sourceRoot);
    if (!normalized) {
      return value;
    }
    const target = entries.get(normalized);
    const targetPath = target?.localPath ?? localPathFor(new URL(normalized), sourceRoot, "text/html");
    let link = relative(dirname(entry.localPath), targetPath).replaceAll(sep, "/");
    if (!link.startsWith(".")) {
      link = `./${link}`;
    }
    return `${link}${fragment}`;
  };

  if (entry.contentType.startsWith("text/html") || entry.localPath.endsWith(".html")) {
    return text.replace(/((?:href|src)\s*=\s*["'])([^"']+)(["'])/gi, (_all, prefix, value, suffix) => {
      return `${prefix}${replace(value)}${suffix}`;
    });
  }
  return text.replace(/(url\(\s*["']?)([^)'"\s]+)(["']?\s*\))/gi, (_all, prefix, value, suffix) => {
    return `${prefix}${replace(value)}${suffix}`;
  });
}

async function downloadWithRetry(url, options) {
  let lastError = "Download failed";
  for (let attempt = 1; attempt <= options.retries + 1; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs);
    try {
      const response = await options.fetchImpl(url, {
        headers: { Authorization: options.authorization },
        redirect: "follow",
        signal: controller.signal
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      return {
        ok: true,
        url: canonicalUrl(response.url || url),
        contentType: (response.headers.get("content-type") || contentTypeFromPath(new URL(url).pathname)).split(";")[0].toLowerCase(),
        body: Buffer.from(await response.arrayBuffer()),
        attempts: attempt
      };
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (attempt <= options.retries) {
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 150 * 2 ** (attempt - 1)));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, url, error: lastError, attempts: options.retries + 1 };
}

function normalizeScopedUrl(value, pageUrl, sourceRoot) {
  const cleaned = cleanReference(value);
  if (!cleaned || /^(?:data|mailto|tel|javascript):/i.test(cleaned) || cleaned.startsWith("#")) {
    return null;
  }
  let url;
  try {
    url = new URL(cleaned, pageUrl);
  } catch {
    return null;
  }
  if (url.origin !== sourceRoot.origin || !url.pathname.startsWith(sourceRoot.pathname)) {
    return null;
  }
  const decodedPath = decodeURIComponent(url.pathname);
  if (/[{},()]|(?:^|\/)(?:[^/]*-)?[0-9a-f]{3}$/i.test(decodedPath)) {
    return null;
  }
  url.hash = "";
  url.search = "";
  return canonicalUrl(url.href);
}

function cleanReference(value) {
  return value
    .trim()
    .replace(/[),.;]+$/g, "")
    .replaceAll("&amp;", "&");
}

function canonicalUrl(value) {
  const url = new URL(value);
  url.hash = "";
  url.search = "";
  return url.href;
}

function portalRoot(value) {
  const url = new URL(value);
  url.hash = "";
  url.search = "";
  if (!url.pathname.endsWith("/")) {
    url.pathname += "/";
  }
  return url;
}

function localPathFor(url, sourceRoot, contentType) {
  let relativePath = decodeURIComponent(url.pathname.slice(sourceRoot.pathname.length)).replace(/^\/+/, "");
  if (!relativePath || url.pathname.endsWith("/") || (!extname(relativePath) && contentType.startsWith("text/html"))) {
    relativePath = `${relativePath.replace(/\/$/, "")}${relativePath ? "/" : ""}index.html`;
  }
  return relativePath.replaceAll("/", sep);
}

function isText(contentType, localPath) {
  return TEXT_TYPES.has(contentType) || /\.(?:html?|css|js|json|xml|txt|md)$/i.test(localPath);
}

function isRewritable(contentType, localPath) {
  return contentType.startsWith("text/html") || contentType === "text/css" || /\.(?:html?|css)$/i.test(localPath);
}

function contentTypeFromPath(pathname) {
  const extension = extname(pathname).toLowerCase();
  return (
    {
      ".css": "text/css",
      ".js": "application/javascript",
      ".json": "application/json",
      ".svg": "image/svg+xml",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".woff2": "font/woff2",
      ".pdf": "application/pdf"
    }[extension] || "text/html"
  );
}

function assertInside(root, candidate) {
  const prefix = `${resolve(root)}${sep}`;
  if (candidate !== resolve(root) && !candidate.startsWith(prefix)) {
    throw new Error(`Refusing to write outside mirror directory: ${candidate}`);
  }
}

function buildIndex(manifest) {
  const pages = manifest.entries.filter((entry) => entry.localPath.endsWith(".html"));
  return `# Octopus documentation offline index\n\nCaptured ${manifest.capturedAt} from ${manifest.sourceUrl}.\n\nDownloaded ${manifest.downloaded} resources; ${manifest.failures.length} failures.\n\n${pages
    .map((entry) => `- [${entry.route}](${entry.localPath})`)
    .join("\n")}\n`;
}

function mirrorReadme(sourceUrl) {
  return `# Octopus documentation mirror\n\nThis directory is generated from ${sourceUrl}. Credentials are never stored.\n\nRefresh from the repository root:\n\n\`\`\`powershell\n+$env:OCTOPUS_DOCS_URL='http://your-octopus-host/docs/'\n+$env:OCTOPUS_DOCS_USER='your-user'\n+$env:OCTOPUS_DOCS_PASSWORD='your-password'\n+npm run docs:mirror\n+npm run docs:check\n+\`\`\`\n\nServe locally:\n\n\`\`\`powershell\n+npm run docs:serve\n+\`\`\`\n\nThen open http://127.0.0.1:4174/. The server also maps /docs/ URLs for compatibility with the original portal.\n`;
}

async function runCli() {
  const sourceUrl = process.env.OCTOPUS_DOCS_URL;
  const username = process.env.OCTOPUS_DOCS_USER;
  const password = process.env.OCTOPUS_DOCS_PASSWORD;
  if (!sourceUrl || !username || !password) {
    throw new Error("OCTOPUS_DOCS_URL, OCTOPUS_DOCS_USER, and OCTOPUS_DOCS_PASSWORD are required");
  }
  const manifest = await mirrorPortal({
    sourceUrl,
    username,
    password,
    outputDir: resolve("docs/octopus-portal")
  });
  process.stdout.write(`Mirrored ${manifest.downloaded} resources with ${manifest.failures.length} failures.\n`);
  if (manifest.failures.length > 0) {
    process.exitCode = 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await runCli();
}
