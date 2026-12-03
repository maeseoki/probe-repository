import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import {
  formatVersionedMediaPath,
  derivePairedAssetRelativePaths,
  resolvePublicMediaUrl,
  TechnicalRecordSchema,
  SCHEMA_VERSION,
} from "../packages/core/src/index.js";
import {
  assertReleaseConfigSafe,
  diagnoseReleaseTools,
  enrichTechnicalRecordsForExport,
  evaluateCloudflareHeaders,
  isLocalOrProvisionalUrl,
  isSupportedOfficialRcloneVersion,
  parseCloudflareHeadersFile,
  resolveNativeBinary,
  runBackupManifest,
  runReleaseDeploy,
  runReleasePruneMedia,
  runReleaseRollback,
  rcloneCopyIncremental,
  rcloneListObjectsRecursive,
  startTwoOriginPreviewServers,
  type ResolvedReleaseConfig,
} from "../packages/pipeline/src/index.js";
import {
  RCLONE_DEB,
  RCLONE_DEB_SHA256,
  RCLONE_GPG_FINGERPRINT,
  isOfficialRcloneVersionSupported,
  parseRcloneVersion,
  parseSha256SumsLine,
  verifyGpgStatusOutput,
} from "../scripts/install-rclone.mjs";
import {
  buildCloudflareHeadersFile,
  buildRobotsTxt,
  resolveEffectiveIndexingPolicy,
} from "../site/scripts/deploy-headers.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const siteDist = path.join(repoRoot, "site", "dist");
const hasSiteDist = fs.existsSync(path.join(siteDist, "index.html"));
const tmpRoots: string[] = [];

afterAll(async () => {
  await Promise.all(
    tmpRoots.splice(0).map((dir) => fsp.rm(dir, { recursive: true, force: true })),
  );
});

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix));
  tmpRoots.push(dir);
  return dir;
}

describe("Phase 5 deploy configuration, headers, media versioning & guardrails", () => {
  it("computes idempotent content-hash media keys and derives paired WebP/PNG paths", () => {
    const hash = "abcdef012345".repeat(5) + "abcd";
    expect(hash).toHaveLength(64);
    expect(
      formatVersionedMediaPath("corpus/ford-workshop-es/pages/p1465.master.png", hash, "content-hash"),
    ).toBe("/media/corpus/ford-workshop-es/pages/p1465.abcdef012345.master.png");
    expect(
      formatVersionedMediaPath("corpus/ford-workshop-es/pages/web/p1465.web.webp", hash, "content-hash"),
    ).toBe("/media/corpus/ford-workshop-es/pages/web/p1465.abcdef012345.web.webp");
    expect(
      resolvePublicMediaUrl(
        "/media/corpus/ford-workshop-es/pages/web/p1465.abcdef012345.web.webp",
        "https://media.archive.example.org/",
      ),
    ).toBe("https://media.archive.example.org/media/corpus/ford-workshop-es/pages/web/p1465.abcdef012345.web.webp");
    expect(derivePairedAssetRelativePaths("corpus/haynes/figures/assets/fig_01.master.png")).toEqual({
      masterRelPath: "corpus/haynes/figures/assets/fig_01.master.png",
      webRelPath: "corpus/haynes/figures/assets/fig_01.web.webp",
    });
  });

  it("generates Cloudflare _headers and robots.txt aligned with indexingPolicy and external media origin", () => {
    expect(resolveEffectiveIndexingPolicy("http://127.0.0.1:4321", "allow")).toBe("noindex");
    expect(resolveEffectiveIndexingPolicy("https://probe-archive.ci.invalid", "allow")).toBe("noindex");
    expect(resolveEffectiveIndexingPolicy("https://archive.example.org", "allow")).toBe("allow");

    const allowRobots = buildRobotsTxt("https://archive.example.org/", "allow");
    expect(allowRobots).toContain("Allow: /");
    expect(allowRobots).toContain("Sitemap: https://archive.example.org/sitemap-index.xml");

    const noindexRobots = buildRobotsTxt("https://archive.example.org", "noindex");
    expect(noindexRobots).toContain("Disallow: /");

    const hdrsAccess = buildCloudflareHeadersFile({
      mediaBaseUrl: "https://media.archive.org",
      indexingPolicy: "noindex",
    });
    expect(hdrsAccess).toContain("X-Robots-Tag: noindex, nofollow, noarchive");
    expect(hdrsAccess).toContain("img-src 'self' data: blob: https://media.archive.org");
    expect(hdrsAccess).toContain("connect-src 'self' https://media.archive.org");
    expect(hdrsAccess).toContain("Content-Type: application/wasm");
    expect(hdrsAccess).toContain("Cache-Control: public, max-age=31536000, immutable");
    expect(hdrsAccess).toContain("Cache-Control: public, max-age=300, must-revalidate");
    expect(hdrsAccess).toContain("! Cache-Control");

    // B1: Verify Cloudflare comma-merge semantics + absence of duplicate header values across all routes
    const unfixedSynthetic = parseCloudflareHeadersFile(
      ["/*", "  Cache-Control: public, max-age=300", "/_astro/*", "  Cache-Control: public, max-age=31536000, immutable"].join("\n"),
    );
    expect(evaluateCloudflareHeaders(unfixedSynthetic, "/_astro/app.js")["Cache-Control"]).toBe(
      "public, max-age=300, public, max-age=31536000, immutable",
    );

    const parsedProductionHeaders = parseCloudflareHeadersFile(hdrsAccess);
    const expectedRoutes: Array<{ path: string; mime?: string; cache: string; contentType?: string; acao?: string }> = [
      { path: "/", mime: "text/html; charset=utf-8", cache: "public, max-age=300, must-revalidate" },
      { path: "/_astro/app.js", mime: "application/javascript; charset=utf-8", cache: "public, max-age=31536000, immutable" },
      { path: "/media/sample.webp", mime: "image/webp", cache: "public, max-age=31536000, immutable", acao: "*" },
      { path: "/pagefind/pagefind.js", mime: "application/javascript; charset=utf-8", cache: "public, max-age=3600, stale-while-revalidate=86400" },
      { path: "/pagefind/pagefind.wasm", mime: "application/wasm", cache: "public, max-age=3600, stale-while-revalidate=86400", contentType: "application/wasm" },
      { path: "/md/sample.md", cache: "public, max-age=300, must-revalidate", contentType: "text/markdown; charset=utf-8", acao: "*" },
      { path: "/index/sections.jsonl", cache: "public, max-age=300, must-revalidate", contentType: "application/x-ndjson; charset=utf-8", acao: "*" },
      { path: "/index/technical/obd1_dtc.jsonl", cache: "public, max-age=300, must-revalidate", contentType: "application/x-ndjson; charset=utf-8", acao: "*" },
      { path: "/index/documents.json", cache: "public, max-age=300, must-revalidate", contentType: "application/json; charset=utf-8", acao: "*" },
      { path: "/index/technical/manifest.json", cache: "public, max-age=300, must-revalidate", contentType: "application/json; charset=utf-8", acao: "*" },
      { path: "/overrides/sample.json", cache: "public, max-age=300, must-revalidate", contentType: "application/json; charset=utf-8" },
      { path: "/llms.txt", cache: "public, max-age=300, must-revalidate", contentType: "text/plain; charset=utf-8" },
      { path: "/robots.txt", cache: "public, max-age=300, must-revalidate", contentType: "text/plain; charset=utf-8" },
    ];
    for (const r of expectedRoutes) {
      const evaluated = evaluateCloudflareHeaders(parsedProductionHeaders, r.path, r.mime);
      expect(evaluated["Cache-Control"]).toBe(r.cache);
      if (r.contentType) {
        expect(evaluated["Content-Type"]).toBe(r.contentType);
        expect(evaluated["Content-Type"]).not.toContain(",");
      }
      if (r.acao) {
        expect(evaluated["Access-Control-Allow-Origin"]).toBe(r.acao);
      }
      expect(evaluated["X-Frame-Options"]).toBe("DENY");
    }
  });

  it("enforces production URL, profile, r2.dev, and copyright safety guardrails", async () => {
    const baseCfg: ResolvedReleaseConfig = {
      repoRoot,
      profile: "complete",
      environment: "production-access",
      indexingPolicy: "noindex",
      mediaVersioning: "content-hash",
      siteUrl: "https://archive.tudominio.net",
      mediaBaseUrl: "https://media.tudominio.net",
      cloudflareAccountId: "acct",
      cloudflareProjectName: "probe-archive",
      r2BucketName: "probe-archive-media",
      rcloneRemoteName: "r2-probe",
      transfers: 16,
      checkers: 32,
      retries: 5,
    };

    await expect(assertReleaseConfigSafe(baseCfg)).resolves.toEqual([]);
    await expect(
      assertReleaseConfigSafe({ ...baseCfg, siteUrl: "https://probe-archive.example" }),
    ).rejects.toThrow(/provisional or local SITE_URL/i);
    await expect(
      assertReleaseConfigSafe({ ...baseCfg, mediaBaseUrl: "https://pub-abc123.r2.dev" }),
    ).rejects.toThrow(/r2\.dev/i);
    await expect(
      assertReleaseConfigSafe({ ...baseCfg, profile: "public" }),
    ).rejects.toThrow(/reduced profile/i);
    await expect(
      assertReleaseConfigSafe({ ...baseCfg, environment: "production-public" }),
    ).rejects.toThrow(/private_only/i);

    // NB5: IPv6 loopback, 0.0.0.0 and RFC1918 addresses are detected as local/provisional
    expect(isLocalOrProvisionalUrl("http://[::1]:4321")).toBe(true);
    expect(isLocalOrProvisionalUrl("http://0.0.0.0:4321")).toBe(true);
    expect(isLocalOrProvisionalUrl("http://192.168.1.10:8080")).toBe(true);
    expect(isLocalOrProvisionalUrl("http://10.0.0.5:8080")).toBe(true);
    expect(isLocalOrProvisionalUrl("https://archive.tudominio.net")).toBe(false);

    // B2: root wrangler.jsonc enforces workers_dev=false and preview_urls=false
    const rootWrangler = JSON.parse(fs.readFileSync(path.join(repoRoot, "wrangler.jsonc"), "utf8")) as {
      workers_dev?: boolean;
      preview_urls?: boolean;
    };
    expect(rootWrangler.workers_dev).toBe(false);
    expect(rootWrangler.preview_urls).toBe(false);
  });

  it("falls back to DEFAULT_REPO_ROOT user-space sysroot when repoRoot is an isolated temp directory", async () => {
    const isolatedRoot = await makeTempDir("probe-isolated-bin-");
    const tesseract = resolveNativeBinary("tesseract", isolatedRoot);
    expect(tesseract.path).not.toBeNull();
    expect(["system_path", "local_sysroot"]).toContain(tesseract.source);
  });

  it("enforces official non-DEV rclone >= 1.76.0 and validates GPG/SHA-256 verification helpers", async () => {
    expect(isOfficialRcloneVersionSupported("rclone v1.76.0\n- os/version: ubuntu 26.04")).toBe(true);
    expect(isSupportedOfficialRcloneVersion("rclone v1.76.0")).toBe(true);
    expect(isOfficialRcloneVersionSupported("rclone v1.60.1-DEV")).toBe(false);
    expect(isSupportedOfficialRcloneVersion("rclone v1.60.1-DEV")).toBe(false);
    expect(isOfficialRcloneVersionSupported("rclone v1.75.2")).toBe(false);
    expect(parseRcloneVersion("rclone v1.76.0")?.minor).toBe(76);

    const parsedSum = parseSha256SumsLine(
      `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  other.zip\n${RCLONE_DEB_SHA256}  ${RCLONE_DEB}\n`,
      RCLONE_DEB,
    );
    expect(parsedSum).toBe(RCLONE_DEB_SHA256);

    expect(
      verifyGpgStatusOutput(
        `[GNUPG:] GOODSIG 93935E02FF3B54FA Nick Craig-Wood\n[GNUPG:] VALIDSIG ${RCLONE_GPG_FINGERPRINT} 2026-11-06 0 0 4 0 17 2 00 ${RCLONE_GPG_FINGERPRINT}`,
        RCLONE_GPG_FINGERPRINT,
      ),
    ).toBe(true);
    expect(
      verifyGpgStatusOutput(
        `[GNUPG:] BADSIG DEADBEEFDEADBEEF Attacker\n`,
        RCLONE_GPG_FINGERPRINT,
      ),
    ).toBe(false);

    const tools = await diagnoseReleaseTools(repoRoot);
    expect(tools.wrangler.available).toBe(true);
    expect(tools.rclone.available).toBe(true);
    expect(isSupportedOfficialRcloneVersion(tools.rclone.version)).toBe(true);
  });

  it("enriches technical-index records with HTTP-resolvable URLs while keeping canonical relativePath", () => {
    const sample = TechnicalRecordSchema.parse({
      schemaVersion: SCHEMA_VERSION,
      recordId: "tech:cooling_system:fan-test",
      domain: "cooling_system",
      title: "Prueba relé ventilador",
      summary: "Resumen técnico verificable.",
      componentName: "Relé ventilador",
      system: "Refrigeración",
      applicability: {
        make: "Ford",
        model: "Probe",
        generation: "2G (1993-1997)",
        years: { from: 1993, to: 1994 },
        engines: ["KL-DE 2.5L V6"],
        transmissions: ["unknown"],
        markets: ["Europe"],
      },
      variantScope: "ford_es_93_manual",
      provenance: [
        {
          sourceId: "ford-workshop-es",
          edition: "12/93",
          physicalPages: { start: 1465, end: 1465 },
          printedPages: "unknown",
        },
      ],
      evidenceAssets: [
        {
          kind: "page",
          sourceId: "ford-workshop-es",
          physicalPage: 1465,
          relativePath: "corpus/ford-workshop-es/pages/p1465.master.png",
          publicationStatus: "private_only",
        },
        {
          kind: "override",
          sourceId: "ford-workshop-es",
          physicalPage: 574,
          relativePath: "overrides/ford-workshop-es/pages/p0574.override.json",
          publicationStatus: "private_only",
        },
      ],
      verificationStatus: "agent_reviewed",
      publicationStatus: "public",
    });

    const enriched = enrichTechnicalRecordsForExport({
      records: [sample],
      includeCorpusManuals: true,
      resolveMediaUrl: (relPath) => `https://media.example.org/media/${relPath}`,
      resolveSectionUrl: (sourceId, page) => `/manuals/${sourceId}/cooling/sec-03-03b/#page-p${page}`,
    });

    expect(enriched[0]!.webUrl).toBe("/technical-index/cooling_system/#tech:cooling_system:fan-test");
    expect(enriched[0]!.evidenceAssets[0]!.relativePath).toBe("corpus/ford-workshop-es/pages/p1465.master.png");
    expect(enriched[0]!.evidenceAssets[0]!.masterUrl).toBe(
      "https://media.example.org/media/corpus/ford-workshop-es/pages/p1465.master.png",
    );
    expect(enriched[0]!.evidenceAssets[0]!.webUrl).toBe(
      "https://media.example.org/media/corpus/ford-workshop-es/pages/web/p1465.web.webp",
    );
    expect(enriched[0]!.evidenceAssets[0]!.sectionUrl).toBe(
      "/manuals/ford-workshop-es/cooling/sec-03-03b/#page-p1465",
    );
    expect(enriched[0]!.evidenceAssets[1]!.webUrl).toBe("/overrides/ford-workshop-es/pages/p0574.override.json");
  });

  it("performs non-destructive incremental rclone copy and enforces dry-run guard in prune-media", async () => {
    const workDir = await makeTempDir("probe-rclone-sim-");
    const relRoot = path.join(workDir, "workspace", "releases", "rel-001");
    const mediaStage = path.join(relRoot, "media-stage");
    const targetBucket = path.join(workDir, "bucket-sim");

    const sampleRelKey = "media/corpus/test/p0001.aabbccddeeff.web.webp";
    const orphanRelKey = "media/corpus/test/p0000.oldoldoldold.web.webp";
    const sampleBytes = Buffer.from("synthetic webp payload");
    await fsp.mkdir(path.dirname(path.join(mediaStage, sampleRelKey)), { recursive: true });
    await fsp.writeFile(path.join(mediaStage, sampleRelKey), sampleBytes);
    await fsp.mkdir(path.dirname(path.join(targetBucket, orphanRelKey)), { recursive: true });
    await fsp.writeFile(path.join(targetBucket, orphanRelKey), Buffer.from("orphan object"));

    await fsp.writeFile(
      path.join(relRoot, "media-objects.jsonl"),
      JSON.stringify({
        mediaKey: sampleRelKey,
        sourceRelPath: "corpus/test/p0001.web.webp",
        sha256: crypto.createHash("sha256").update(sampleBytes).digest("hex"),
        sizeBytes: sampleBytes.length,
        contentType: "image/webp",
        sourceId: "test",
        kind: "page_web",
      }) + "\n",
    );
    await fsp.writeFile(path.join(relRoot, "web-files.jsonl"), "");
    await fsp.writeFile(
      path.join(relRoot, "release-manifest.json"),
      JSON.stringify({
        schemaVersion: SCHEMA_VERSION,
        releaseId: "rel-001",
        createdAt: new Date().toISOString(),
        environment: "local-preview",
        indexingPolicy: "noindex",
        profile: "complete",
        editionKind: "complete_edition",
        mediaVersioning: "content-hash",
        git: { commitSha: "e932db6", branch: "main", dirty: false, dirtyFilesCount: 0 },
        urls: { siteUrl: "http://127.0.0.1:4321", mediaBaseUrl: "http://127.0.0.1:4322" },
        cloudflareTarget: { workerName: "probe-archive", r2BucketName: "bucket-sim" },
        sources: [],
        toolVersions: { node: process.version },
        contractVersions: { coreSchemaVersion: SCHEMA_VERSION, schemaCount: 17, schemasSha256: "a".repeat(64) },
        counts: {
          htmlPages: 1,
          staticWebFiles: 1,
          markdownFiles: 0,
          chunkFiles: 0,
          indexFiles: 0,
          mediaObjects: 1,
          mediaMasterPngs: 0,
          mediaWebps: 1,
          sections: 0,
          figures: 0,
          tables: 0,
          technicalRecords: 0,
          overridesApplied: 0,
        },
        sizes: {
          webTotalBytes: 100,
          webMaxFileBytes: 100,
          webMaxFilePath: "index.html",
          mediaTotalBytes: sampleBytes.length,
          mediaMasterBytes: 0,
          mediaWebpBytes: sampleBytes.length,
          combinedTotalBytes: 100 + sampleBytes.length,
        },
        cloudflareLimits: {
          workersStaticMaxFiles: 20000,
          workersStaticMaxFileBytes: 26214400,
          withinWorkersFreeLimits: true,
        },
        webArtifactsHash: "b".repeat(64),
        mediaArtifactsHash: "c".repeat(64),
        webManifestPath: "web-files.jsonl",
        mediaManifestPath: "media-objects.jsonl",
        validation: { ok: true, corpusValidationOk: true, errors: [], warnings: [] },
        deployment: { mediaUploaded: false, webDeployed: false, notes: [] },
      }),
    );

    const copyRes = await rcloneCopyIncremental({
      repoRoot,
      sourceDir: mediaStage,
      target: targetBucket,
      isLocalFilesystem: true,
    });
    expect(copyRes.exitCode).toBe(0);

    // Non-destructive copy MUST keep pre-existing orphan object intact (never sync --delete)
    const listed = await rcloneListObjectsRecursive({
      repoRoot,
      target: targetBucket,
      isLocalFilesystem: true,
    });
    const keys = new Set(listed.map((x) => x.Path));
    expect(keys.has(sampleRelKey)).toBe(true);
    expect(keys.has(orphanRelKey)).toBe(true);

    // Non-media root marker file inside targetBucket MUST be untouched by media-scoped prune listing
    await fsp.writeFile(path.join(targetBucket, "keep-root-marker.txt"), Buffer.from("root bucket note"));

    // Prune in dry-run reports 1 unreferenced object and deletes 0
    await fsp.mkdir(path.join(workDir, "sources"), { recursive: true });
    await fsp.copyFile(path.join(repoRoot, "sources/export-profiles.yaml"), path.join(workDir, "sources/export-profiles.yaml"));
    const prunePlan = await runReleasePruneMedia({
      repoRoot: workDir,
      targetDir: targetBucket,
      dryRun: true,
    });
    expect(prunePlan.dryRun).toBe(true);
    expect(prunePlan.unreferencedObjectsCount).toBe(1);
    expect(prunePlan.deletedCount).toBe(0);
    expect(prunePlan.unreferencedSample).not.toContain("keep-root-marker.txt");
    expect(fs.existsSync(path.join(targetBucket, orphanRelKey))).toBe(true);
    expect(fs.existsSync(path.join(targetBucket, "keep-root-marker.txt"))).toBe(true);

    // Also verify two-origin HTTP server serves web 200, 404.html status 404, _headers, and immutable media CORS
    const webDir = path.join(relRoot, "web");
    await fsp.mkdir(path.join(webDir, "manuals"), { recursive: true });
    await fsp.writeFile(path.join(webDir, "index.html"), "<!doctype html><html><body>Probe Archive</body></html>");
    await fsp.writeFile(path.join(webDir, "manuals", "index.html"), "<!doctype html><html><body>Manuales</body></html>");
    await fsp.writeFile(path.join(webDir, "404.html"), "<!doctype html><html><body>Página no encontrada (404)</body></html>");
    await fsp.writeFile(path.join(webDir, "robots.txt"), buildRobotsTxt("http://127.0.0.1:4321", "noindex"));
    await fsp.writeFile(path.join(webDir, "sitemap-index.xml"), "<sitemapindex/>");
    await fsp.writeFile(path.join(webDir, "llms.txt"), "Probe Archive");
    await fsp.writeFile(
      path.join(webDir, "_headers"),
      buildCloudflareHeadersFile({ mediaBaseUrl: "http://127.0.0.1:4322", indexingPolicy: "noindex" }),
    );
    await fsp.writeFile(
      path.join(relRoot, "wrangler.release.jsonc"),
      JSON.stringify({ name: "probe-archive", compatibility_date: "2026-12-01", workers_dev: false, preview_urls: false }),
    );
    await fsp.writeFile(
      path.join(relRoot, "web-files.jsonl"),
      ["index.html", "manuals/index.html", "404.html", "_headers", "robots.txt", "sitemap-index.xml", "llms.txt"]
        .map((rel) => {
          const data = fs.readFileSync(path.join(webDir, rel));
          return JSON.stringify({
            path: rel,
            sizeBytes: data.length,
            sha256: crypto.createHash("sha256").update(data).digest("hex"),
          });
        })
        .join("\n") + "\n",
    );
    const webJsonlBuf = fs.readFileSync(path.join(relRoot, "web-files.jsonl"));
    const mediaJsonlBuf = fs.readFileSync(path.join(relRoot, "media-objects.jsonl"));
    const updatedManifest = JSON.parse(fs.readFileSync(path.join(relRoot, "release-manifest.json"), "utf8"));
    updatedManifest.sources = [
      {
        sourceId: "ford-workshop-es",
        title: "Manual Taller",
        edition: "12/93",
        publicationStatus: "private_only",
        sha256: "d".repeat(64),
        sizeBytes: 100,
        pageCount: 1,
        originalVerifiedOnDisk: true,
      },
    ];
    updatedManifest.webArtifactsHash = crypto.createHash("sha256").update(webJsonlBuf).digest("hex");
    updatedManifest.mediaArtifactsHash = crypto.createHash("sha256").update(mediaJsonlBuf).digest("hex");
    await fsp.writeFile(path.join(relRoot, "release-manifest.json"), JSON.stringify(updatedManifest));

    // NB1: self-rollback when only 1 release exists must fail explicitly
    await expect(
      runReleaseRollback({ repoRoot: workDir, toReleaseId: "previous", dryRun: true }),
    ).rejects.toThrow(/No distinct previous release/i);

    // B2: refuse live deployment of non-public sources on local-preview environment
    await expect(
      runReleaseDeploy({ repoRoot: workDir, releaseId: "rel-001", dryRun: false, allowLocalUrls: true }),
    ).rejects.toThrow(/production-access/i);

    // NB3: refuse live deployment when recorded mediaTarget is local filesystem instead of R2 remote
    updatedManifest.environment = "production-access";
    updatedManifest.deployment.mediaUploaded = true;
    updatedManifest.deployment.mediaTarget = targetBucket;
    await fsp.writeFile(path.join(relRoot, "release-manifest.json"), JSON.stringify(updatedManifest));
    await expect(
      runReleaseDeploy({ repoRoot: workDir, releaseId: "rel-001", dryRun: false, allowLocalUrls: true }),
    ).rejects.toThrow(/local\/non-remote/i);

    // NB8: backup manifest skips packages/*/node_modules shims from Tier 1
    await fsp.mkdir(path.join(workDir, "packages/core/src"), { recursive: true });
    await fsp.mkdir(path.join(workDir, "packages/core/node_modules/.bin"), { recursive: true });
    await fsp.writeFile(path.join(workDir, "packages/core/src/index.ts"), "export const ok = true;\n");
    await fsp.writeFile(path.join(workDir, "packages/core/node_modules/.bin/yaml"), "#!/bin/sh\n");
    const backupRes = await runBackupManifest({ repoRoot: workDir });
    const tier1Paths = backupRes.manifest.entries.filter((e) => e.tier === "tier1_irreplaceable").map((e) => e.relativePath);
    expect(tier1Paths).toContain("packages/core/src/index.ts");
    expect(tier1Paths.some((p) => p.includes("node_modules"))).toBe(false);

    const preview = await startTwoOriginPreviewServers({
      repoRoot: workDir,
      releaseId: "rel-001",
      mediaRoot: targetBucket,
      host: "127.0.0.1",
      webPort: 0,
      mediaPort: 0,
    });
    try {
      const homeRes = await fetch(`${preview.webOrigin}/`);
      expect(homeRes.status).toBe(200);
      expect(homeRes.headers.get("x-content-type-options")).toBe("nosniff");
      expect(homeRes.headers.get("content-security-policy")).toContain("http://127.0.0.1:4322");

      const notFoundRes = await fetch(`${preview.webOrigin}/missing-page/`);
      expect(notFoundRes.status).toBe(404);
      expect(await notFoundRes.text()).toContain("Página no encontrada");

      const mediaRes = await fetch(`${preview.mediaOrigin}/${sampleRelKey}`);
      expect(mediaRes.status).toBe(200);
      expect(mediaRes.headers.get("content-type")).toBe("image/webp");
      expect(mediaRes.headers.get("cache-control")).toContain("immutable");
      expect(mediaRes.headers.get("access-control-allow-origin")).toBe("*");
    } finally {
      await preview.close();
    }
  });
});

describe.runIf(hasSiteDist)("Phase 5 Workers Static Assets build output (site/dist)", () => {
  it("emits 404.html, _headers, robots.txt, sitemap-index.xml and clean UX copy", () => {
    for (const rel of ["404.html", "_headers", "robots.txt", "sitemap-index.xml"]) {
      expect(fs.existsSync(path.join(siteDist, rel)), `Missing deploy asset: ${rel}`).toBe(true);
    }
    const homeHtml = fs.readFileSync(path.join(siteDist, "index.html"), "utf8");
    expect(homeHtml).not.toContain("(unknown)");
    expect(homeHtml).not.toContain("PROBE_PROFILE=");
    expect(homeHtml).toContain("<meta name=\"description\"");

    const errorHtml = fs.readFileSync(path.join(siteDist, "404.html"), "utf8");
    expect(errorHtml).toContain("Página no encontrada");

    const headersRaw = fs.readFileSync(path.join(siteDist, "_headers"), "utf8");
    expect(headersRaw).toContain("X-Content-Type-Options: nosniff");
    expect(headersRaw).toContain("Content-Security-Policy:");
  });
});
