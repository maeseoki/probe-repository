import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { ReleaseManifestSchema, type ReleaseManifest } from "@probe/core";
import { runWithConcurrency, sha256Buffer, sha256File } from "../adapters/fs-atomic.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import {
  evaluateCloudflareHeaders,
  isLocalOrProvisionalUrl,
  isR2DevUrl,
  parseCloudflareHeadersFile,
  resolveReleaseDir,
  WORKERS_STATIC_MAX_FILE_BYTES,
  WORKERS_STATIC_MAX_FILES,
} from "./config.js";
import type { MediaObjectManifestItem, WebFileManifestItem } from "./prepare.js";
import { ProgressReporter } from "./progress.js";

export interface ReleaseValidationReport {
  releaseId: string;
  releaseDir: string;
  ok: boolean;
  checkedWebFiles: number;
  checkedMediaObjects: number;
  checkedMediaUrls: number;
  errors: string[];
  warnings: string[];
}

export async function runReleaseValidate(options: {
  repoRoot?: string;
  releaseId?: string;
  mediaRoot?: string;
  allowLocalUrls?: boolean;
  quickHashCheck?: boolean;
} = {}): Promise<ReleaseValidationReport> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const { releaseId, releaseDir, manifest } = await resolveReleaseDir(repoRoot, options.releaseId);
  ReleaseManifestSchema.parse(manifest);

  const webDir = path.join(releaseDir, "web");
  const mediaRoot = options.mediaRoot
    ? path.resolve(options.mediaRoot)
    : path.join(releaseDir, "media-stage");
  const errors: string[] = [];
  const warnings: string[] = [...manifest.validation.warnings];

  const isProd =
    manifest.environment === "production-access" ||
    manifest.environment === "production-public";

  if (isProd && !options.allowLocalUrls) {
    if (isLocalOrProvisionalUrl(manifest.urls.siteUrl)) {
      errors.push(`Production release has provisional/local siteUrl: ${manifest.urls.siteUrl}`);
    }
    if (manifest.urls.mediaBaseUrl) {
      if (isLocalOrProvisionalUrl(manifest.urls.mediaBaseUrl)) {
        errors.push(`Production release has provisional/local mediaBaseUrl: ${manifest.urls.mediaBaseUrl}`);
      }
      if (isR2DevUrl(manifest.urls.mediaBaseUrl)) {
        errors.push(`Production release uses forbidden r2.dev domain: ${manifest.urls.mediaBaseUrl}`);
      }
    }
  }

  for (const requiredRel of ["index.html", "404.html", "_headers", "robots.txt", "sitemap-index.xml", "llms.txt"]) {
    if (!fs.existsSync(path.join(webDir, requiredRel))) {
      errors.push(`Missing required static asset in web/: ${requiredRel}`);
    }
  }

  const wranglerCfgPath = path.join(releaseDir, "wrangler.release.jsonc");
  if (!fs.existsSync(wranglerCfgPath)) {
    errors.push(`Missing wrangler.release.jsonc in ${releaseDir}`);
  } else {
    try {
      const wranglerCfg = JSON.parse(await fsp.readFile(wranglerCfgPath, "utf8")) as {
        workers_dev?: boolean;
        preview_urls?: boolean;
      };
      const hasNonPublic = manifest.sources.some((s) => s.publicationStatus !== "public");
      if (hasNonPublic) {
        if (wranglerCfg.workers_dev !== false) {
          errors.push("wrangler.release.jsonc must set workers_dev: false for non-public sources.");
        }
        if (wranglerCfg.preview_urls !== false) {
          errors.push("wrangler.release.jsonc must set preview_urls: false for non-public sources.");
        }
      }
    } catch {
      errors.push(`Invalid JSON in ${wranglerCfgPath}`);
    }
  }

  const headersFilePath = path.join(webDir, "_headers");
  if (fs.existsSync(headersFilePath)) {
    const parsedRules = parseCloudflareHeadersFile(await fsp.readFile(headersFilePath, "utf8"));
    const probePaths = [
      "/",
      "/_astro/app.js",
      "/media/sample.webp",
      "/pagefind/pagefind.js",
      "/pagefind/pagefind.wasm",
      "/md/sample.md",
      "/index/sections.jsonl",
      "/index/technical/obd1_dtc.jsonl",
      "/index/documents.json",
      "/index/technical/manifest.json",
      "/overrides/sample.json",
      "/llms.txt",
      "/robots.txt",
    ];
    for (const p of probePaths) {
      const evaluated = evaluateCloudflareHeaders(parsedRules, p);
      if (evaluated["Content-Type"]?.includes(",")) {
        errors.push(`Merged duplicate Content-Type header in _headers for ${p}: ${evaluated["Content-Type"]}`);
      }
      if (evaluated["Access-Control-Allow-Origin"]?.includes(",")) {
        errors.push(`Merged duplicate Access-Control-Allow-Origin header in _headers for ${p}`);
      }
      if (evaluated["X-Frame-Options"]?.includes(",")) {
        errors.push(`Merged duplicate X-Frame-Options header in _headers for ${p}`);
      }
      const cc = evaluated["Cache-Control"] ?? "";
      if (cc.includes("max-age=300") && (cc.includes("max-age=31536000") || cc.includes("max-age=3600"))) {
        errors.push(`Conflicting merged Cache-Control directives in _headers for ${p}: ${cc}`);
      }
    }
  }

  const webJsonlRaw = await fsp.readFile(path.join(releaseDir, manifest.webManifestPath), "utf8");
  if (sha256Buffer(webJsonlRaw) !== manifest.webArtifactsHash) {
    errors.push("webArtifactsHash mismatch against web-files.jsonl");
  }
  const webItems: WebFileManifestItem[] = webJsonlRaw
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line) as WebFileManifestItem);

  const mediaJsonlRaw = await fsp.readFile(path.join(releaseDir, manifest.mediaManifestPath), "utf8");
  if (sha256Buffer(mediaJsonlRaw) !== manifest.mediaArtifactsHash) {
    errors.push("mediaArtifactsHash mismatch against media-objects.jsonl");
  }
  const mediaItems: MediaObjectManifestItem[] = mediaJsonlRaw
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line) as MediaObjectManifestItem);

  if (webItems.length > WORKERS_STATIC_MAX_FILES) {
    errors.push(`Web file count ${webItems.length} exceeds Workers Free limit (${WORKERS_STATIC_MAX_FILES})`);
  }

  const webReporter = new ProgressReporter({
    stage: "validate-web",
    totalItems: webItems.length,
    totalBytes: manifest.sizes.webTotalBytes,
  });

  const mediaKeysSet = new Set(mediaItems.map((m) => m.mediaKey));
  const mediaBasePrefix = manifest.urls.mediaBaseUrl.replace(/\/+$/, "");
  const checkedMediaUrlsSet = new Set<string>();

  await runWithConcurrency(webItems, 12, async (item) => {
    const abs = path.join(webDir, item.path);
    if (!fs.existsSync(abs)) {
      errors.push(`Missing web artifact listed in web-files.jsonl: ${item.path}`);
      webReporter.tick(1, 0, 1);
      return;
    }
    const st = await fsp.stat(abs);
    if (st.size !== item.sizeBytes) {
      errors.push(`Size mismatch for web/${item.path}: expected ${item.sizeBytes}, got ${st.size}`);
    }
    if (st.size > WORKERS_STATIC_MAX_FILE_BYTES) {
      errors.push(`File exceeds 25 MiB Workers asset limit: web/${item.path} (${st.size} bytes)`);
    }
    if (!options.quickHashCheck) {
      const actualSha = await sha256File(abs);
      if (actualSha !== item.sha256) {
        errors.push(`SHA-256 mismatch for web/${item.path}`);
      }
    }

    if (/\.(html|md|json|jsonl|txt|xml)$/i.test(item.path)) {
      const text = await fsp.readFile(abs, "utf8");
      if (text.includes("/home/") || text.includes("CLOUDFLARE_API_TOKEN=")) {
        errors.push(`Sensitive local path or token variable name assignment leaked in web/${item.path}`);
      }
      if (isProd && !options.allowLocalUrls && mediaBasePrefix) {
        if (
          text.includes("r2.dev/") ||
          text.includes("http://localhost") ||
          text.includes("http://127.0.0.1") ||
          text.includes("http://[::1]") ||
          text.includes("http://0.0.0.0")
        ) {
          errors.push(`Local or r2.dev URL leaked into production artifact web/${item.path}`);
        }
      }
      if (!item.path.startsWith("pagefind/") && (item.path.endsWith(".html") || item.path.endsWith(".md") || item.path.endsWith(".jsonl"))) {
        for (const match of text.matchAll(/(?:https?:\/\/[^\s"'`)<>]+)?\/(media\/(?:corpus|knowledge)\/[A-Za-z0-9._:/-]+\.(?:webp|png|jpe?g|svg))/g)) {
          const full = match[0];
          const mediaKey = match[1]!;
          if (mediaBasePrefix && full.startsWith("http") && !full.startsWith(`${mediaBasePrefix}/`)) {
            continue;
          }
          checkedMediaUrlsSet.add(mediaKey);
          if (!mediaKeysSet.has(mediaKey)) {
            errors.push(`Unindexed media reference '/${mediaKey}' in web/${item.path}`);
          }
        }
      }
    }
    webReporter.tick(1, item.sizeBytes);
  });
  webReporter.finish();

  const mediaReporter = new ProgressReporter({
    stage: "validate-media",
    totalItems: mediaItems.length,
    totalBytes: manifest.sizes.mediaTotalBytes,
  });

  await runWithConcurrency(mediaItems, 16, async (m) => {
    const abs = path.join(mediaRoot, m.mediaKey);
    if (!fs.existsSync(abs)) {
      errors.push(`Missing staged media object: ${m.mediaKey} (expected at ${abs})`);
      mediaReporter.tick(1, 0, 1);
      return;
    }
    const st = await fsp.stat(abs);
    if (st.size !== m.sizeBytes) {
      errors.push(`Media size mismatch for ${m.mediaKey}: expected ${m.sizeBytes}, got ${st.size}`);
    } else if (!options.quickHashCheck) {
      const actualSha = await sha256File(abs);
      if (actualSha !== m.sha256) {
        errors.push(`Media SHA-256 mismatch for ${m.mediaKey}`);
      }
    }
    mediaReporter.tick(1, m.sizeBytes);
  });
  mediaReporter.finish();

  if (manifest.editionKind === "complete_edition") {
    if (!fs.existsSync(path.join(webDir, "manuals", "index.html"))) {
      errors.push("Complete edition missing web/manuals/index.html");
    }
    if (mediaItems.length === 0) {
      errors.push("Complete edition must include media objects (> 0).");
    }
  }

  if (manifest.profile === "public" && fs.existsSync(path.join(webDir, "manuals"))) {
    errors.push("Privacy leak: public release contains web/manuals/");
  }

  return {
    releaseId,
    releaseDir,
    ok: errors.length === 0,
    checkedWebFiles: webItems.length,
    checkedMediaObjects: mediaItems.length,
    checkedMediaUrls: checkedMediaUrlsSet.size,
    errors,
    warnings,
  };
}
