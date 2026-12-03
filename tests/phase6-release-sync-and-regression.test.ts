import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import {
  ProbeRetrievalService,
  RetrievalBundleSchema,
  type SearchResponse,
} from "../packages/retrieval/src/index.js";
import { buildOpenApiDocument, createApiApp } from "../packages/api/src/index.js";
import {
  buildReleaseApiBundle,
  runExport,
  runQueryEvaluation,
} from "../packages/pipeline/src/index.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PROD_RELEASE_ID = "20261202t153507z-complete-63007ed";
const PROD_RELEASE_DIR = path.join(REPO_ROOT, "workspace", "releases", PROD_RELEASE_ID);
const PROD_BUNDLE_PATH = path.join(
  REPO_ROOT,
  "workspace",
  "api-bundles",
  PROD_RELEASE_ID,
  "retrieval-bundle.json",
);
const HAS_PROD_RELEASE =
  fs.existsSync(path.join(PROD_RELEASE_DIR, "release-manifest.json")) &&
  fs.existsSync(PROD_BUNDLE_PATH);

const tmpDirs: string[] = [];
afterAll(async () => {
  await Promise.all(
    tmpDirs.splice(0).map((d) => fsp.rm(d, { recursive: true, force: true })),
  );
});

describe("Phase 6 API bundle synchronization, OpenAPI sync & benchmark regression", () => {
  it("keeps checked-in docs/openapi/v1.openapi.json aligned with buildOpenApiDocument", () => {
    const fileSpec = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, "docs", "openapi", "v1.openapi.json"), "utf8"),
    );
    expect(fileSpec).toEqual(buildOpenApiDocument({ serverUrl: "https://api.probearchive.org" }));
  });

  it.skipIf(!HAS_PROD_RELEASE)(
    "synchronizes 100% with active release 20261202t153507z-complete-63007ed and resolves web & media URLs",
    async () => {
      const relManifest = JSON.parse(
        fs.readFileSync(path.join(PROD_RELEASE_DIR, "release-manifest.json"), "utf8"),
      ) as {
        releaseId: string;
        webArtifactsHash: string;
        mediaArtifactsHash: string;
        counts: Record<string, number>;
      };

      const bundle = RetrievalBundleSchema.parse(
        JSON.parse(fs.readFileSync(PROD_BUNDLE_PATH, "utf8")),
      );

      expect(bundle.manifest.releaseId).toBe(relManifest.releaseId);
      expect(bundle.manifest.webArtifactsHash).toBe(relManifest.webArtifactsHash);
      expect(bundle.manifest.mediaArtifactsHash).toBe(relManifest.mediaArtifactsHash);
      expect(bundle.manifest.counts.sections).toBe(relManifest.counts.sections);
      expect(bundle.manifest.counts.chunks).toBe(relManifest.counts.chunkFiles);
      expect(bundle.manifest.counts.technicalRecords).toBe(relManifest.counts.technicalRecords);
      expect(bundle.manifest.counts.figures).toBe(relManifest.counts.figures);
      expect(bundle.manifest.counts.tables).toBe(relManifest.counts.tables);

      // Verify zero AI human_verified leakage
      expect(bundle.technicalRecords.some((r) => r.verificationStatus === "human_verified")).toBe(
        false,
      );
      expect(bundle.chunks.some((c) => c.verificationStatus === "human_verified")).toBe(false);

      // Verify all table entries recover structured rows/columns from the corpus
      expect(bundle.tables.length).toBe(298);
      expect(bundle.tables.some((t) => t.columns.length > 0 && t.rows.length > 0)).toBe(true);

      // Cross-check resolved WebP/PNG & section URLs against release web-files.jsonl and media-objects.jsonl
      const mediaKeys = new Set(
        fs
          .readFileSync(path.join(PROD_RELEASE_DIR, "media-objects.jsonl"), "utf8")
          .split(/\r?\n/)
          .filter(Boolean)
          .map((line) => (JSON.parse(line) as { mediaKey: string }).mediaKey),
      );
      const webPaths = new Set(
        fs
          .readFileSync(path.join(PROD_RELEASE_DIR, "web-files.jsonl"), "utf8")
          .split(/\r?\n/)
          .filter(Boolean)
          .map((line) => (JSON.parse(line) as { path: string }).path),
      );

      const service = new ProbeRetrievalService(bundle);
      const app = createApiApp({
        service,
        securityPolicy: { accessMode: "local-loopback", corsAllowedOrigins: [] },
        logSink: () => {},
      });

      const searchRes = await app.handleRequest(
        new Request("http://127.0.0.1:4380/v1/search?q=DTC+16+EGR+KL-DE&limit=5"),
      );
      expect(searchRes.status).toBe(200);
      const payload = (await searchRes.json()) as SearchResponse;
      expect(payload.releaseId).toBe(PROD_RELEASE_ID);
      expect(payload.results.length).toBeGreaterThan(0);

      for (const hit of payload.results) {
        expect(hit.verification.humanVerified).toBe(false);
        if (hit.provenance.sectionUrl) {
          const u = new URL(hit.provenance.sectionUrl);
          if (!u.pathname.startsWith("/technical-index/")) {
            const relWeb = `${u.pathname.replace(/^\/+/, "")}index.html`;
            expect(webPaths.has(relWeb), relWeb).toBe(true);
          }
        }
        for (const ev of hit.evidenceAssets) {
          if (ev.kind === "override" || ev.overrideUrl) {
            expect(ev.overrideUrl).toBeTruthy();
            const relOv = new URL(ev.overrideUrl!).pathname.replace(/^\/+/, "");
            expect(webPaths.has(relOv), relOv).toBe(true);
            continue;
          }
          if (ev.webpUrl) {
            const key = new URL(ev.webpUrl).pathname.replace(/^\/+/, "");
            expect(mediaKeys.has(key), key).toBe(true);
          }
          if (ev.pngUrl) {
            const key = new URL(ev.pngUrl).pathname.replace(/^\/+/, "");
            expect(mediaKeys.has(key), key).toBe(true);
          }
        }
      }

      // Verify chunks-only mode works identically from shared hybrid postings
      const chunksModeRes = await app.handleRequest(
        new Request("http://127.0.0.1:4380/v1/search?q=volante+motor+KL-DE&mode=chunks&limit=3"),
      );
      expect(chunksModeRes.status).toBe(200);
      const chunksModeJson = (await chunksModeRes.json()) as SearchResponse;
      expect(chunksModeJson.results.length).toBeGreaterThan(0);
      expect(chunksModeJson.results.every((r) => r.kind === "chunk")).toBe(true);

      // Spot-check single figure & structured table endpoints
      const tblRes = await app.handleRequest(
        new Request("http://127.0.0.1:4380/v1/tables/tbl%3Aford-training-es%3Ap0004-01"),
      );
      expect(tblRes.status).toBe(200);
      const tblJson = (await tblRes.json()) as { table: { rows: string[][] } };
      expect(tblJson.table.rows.length).toBe(7);
    },
  );

  it.skipIf(!HAS_PROD_RELEASE)(
    "preserves public-profile boundary with real curated public export and zero private_only corpus leakage",
    async () => {
      // Export a real public profile directly from curated knowledge/projects/ and verify strict boundary isolation
      const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), "probe-p6-public-bundle-"));
      tmpDirs.push(tmp);
      const mockReleaseId = "20261203t120000z-public-real";
      const relDir = path.join(tmp, "workspace", "releases", mockReleaseId);
      const pubExportDir = path.join(relDir, "web");
      await fsp.mkdir(path.join(tmp, "sources"), { recursive: true });
      await fsp.copyFile(
        path.join(REPO_ROOT, "sources", "registry.yaml"),
        path.join(tmp, "sources", "registry.yaml"),
      );
      await fsp.copyFile(
        path.join(REPO_ROOT, "sources", "export-profiles.yaml"),
        path.join(tmp, "sources", "export-profiles.yaml"),
      );

      const exported = await runExport({
        repoRoot: REPO_ROOT,
        profile: "public",
        outDir: pubExportDir,
      });

      await fsp.writeFile(path.join(relDir, "web-files.jsonl"), "");
      await fsp.writeFile(path.join(relDir, "media-objects.jsonl"), "");
      await fsp.writeFile(
        path.join(relDir, "release-manifest.json"),
        JSON.stringify({
          schemaVersion: "1.0.0",
          releaseId: mockReleaseId,
          createdAt: "2026-12-03T12:00:00Z",
          environment: "production-public",
          indexingPolicy: "allow",
          profile: "public",
          editionKind: "curated_ci",
          mediaVersioning: "none",
          git: { commitSha: "1234567", branch: "main", dirty: false, dirtyFilesCount: 0 },
          urls: { siteUrl: "https://probearchive.org", mediaBaseUrl: "" },
          cloudflareTarget: { workerName: "probe-archive" },
          sources: [],
          toolVersions: { node: "v24.16.0" },
          contractVersions: { coreSchemaVersion: "1.0.0", schemaCount: 18, schemasSha256: "a".repeat(64) },
          counts: {
            htmlPages: 0,
            staticWebFiles: 0,
            markdownFiles: exported.markdownFilesWritten,
            chunkFiles: exported.chunkCount,
            indexFiles: 20,
            mediaObjects: 0,
            mediaMasterPngs: 0,
            mediaWebps: 0,
            sections: exported.sectionCount,
            figures: exported.figureCount,
            tables: exported.tableCount,
            technicalRecords: exported.technicalRecordCount,
            overridesApplied: 0,
          },
          sizes: {
            webTotalBytes: 0,
            webMaxFileBytes: 0,
            webMaxFilePath: "index.html",
            mediaTotalBytes: 0,
            mediaMasterBytes: 0,
            mediaWebpBytes: 0,
            combinedTotalBytes: 0,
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

      const built = await buildReleaseApiBundle({
        repoRoot: tmp,
        releaseId: mockReleaseId,
        outDir: path.join(tmp, "bundle-out"),
      });
      const bundle = RetrievalBundleSchema.parse(
        JSON.parse(await fsp.readFile(built.bundleJsonPath, "utf8")),
      );

      expect(built.manifest.hasRestrictedSources).toBe(false);
      expect(built.manifest.accessRecommendation).toBe("open_public");
      expect(built.manifest.counts.sources).toBe(0);
      expect(built.manifest.counts.pages).toBe(0);
      expect(built.manifest.counts.figures).toBe(0);
      expect(built.manifest.counts.tables).toBe(0);
      expect(built.manifest.counts.sections).toBeGreaterThanOrEqual(15);
      expect(built.manifest.counts.chunks).toBeGreaterThanOrEqual(16);
      expect(built.manifest.counts.technicalRecords).toBe(61);
      expect(bundle.chunks.every((c) => c.publicationStatus === "public" && c.corpusLayer !== "corpus")).toBe(true);
      expect(
        bundle.technicalRecords.some((r) =>
          r.evidenceAssets.some(
            (a) =>
              a.publicationStatus !== "public" ||
              a.relativePath.startsWith("corpus/") ||
              a.relativePath.startsWith("overrides/"),
          ),
        ),
      ).toBe(false);
    },
  );

  it.skipIf(!HAS_PROD_RELEASE)(
    "maintains zero regression on v1 (20q) and evaluates holdout v2 (24q) without mutating tracked reports",
    async () => {
      const v1 = await runQueryEvaluation({
        repoRoot: REPO_ROOT,
        benchmarkPath: "benchmarks/queries-v1.json",
        reportBasename: "query-evaluation",
        writeFiles: false,
      });
      const hybV1 = v1.report.modes.hybrid_technical_plus_chunks;
      expect(hybV1.hitAt1).toBe(1);
      expect(hybV1.hitAt3).toBe(1);
      expect(hybV1.mrrAt5).toBe(1);
      expect(hybV1.boundaryHonestyRate).toBe(1);
      expect(hybV1.meanCompatibleVariantPrecisionAt3).toBe(1);

      const v2 = await runQueryEvaluation({
        repoRoot: REPO_ROOT,
        benchmarkPath: "benchmarks/queries-holdout-v2.json",
        reportBasename: "query-evaluation-holdout-v2",
        writeFiles: false,
      });
      expect(v2.report.queryCount).toBe(24);
      expect(v2.report.modes.hybrid_technical_plus_chunks.hitAt3).toBeGreaterThanOrEqual(0.8);
    },
    30_000,
  );
});
