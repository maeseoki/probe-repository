import path from "node:path";
import { writeJsonAtomic } from "../adapters/fs-atomic.js";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import { loadOptionalEnvFile, resolveReleaseDir } from "./config.js";
import { startTwoOriginPreviewServers, type TwoOriginPreviewHandle } from "./preview.js";

export interface HttpCheckRecord {
  url: string;
  expectedStatus: number;
  actualStatus: number;
  contentType: string;
  cacheControl: string;
  ok: boolean;
  note?: string;
}

export interface ReleaseVerifyReport {
  releaseId: string;
  webOrigin: string;
  mediaOrigin: string;
  totalChecks: number;
  passedChecks: number;
  failedChecks: number;
  checks: HttpCheckRecord[];
  ok: boolean;
}

export async function runReleaseVerify(options: {
  repoRoot?: string;
  releaseId?: string;
  siteUrl?: string;
  mediaBaseUrl?: string;
  mediaRoot?: string;
  spawnLocal?: boolean;
  cfAccessClientId?: string;
  cfAccessClientSecret?: string;
} = {}): Promise<ReleaseVerifyReport> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const { releaseId, releaseDir, manifest } = await resolveReleaseDir(repoRoot, options.releaseId);

  const envFromFile = options.spawnLocal ? {} : loadOptionalEnvFile(path.join(repoRoot, ".env"));
  const cfAccessClientId =
    options.cfAccessClientId ?? process.env.CF_ACCESS_CLIENT_ID ?? envFromFile.CF_ACCESS_CLIENT_ID;
  const cfAccessClientSecret =
    options.cfAccessClientSecret ??
    process.env.CF_ACCESS_CLIENT_SECRET ??
    envFromFile.CF_ACCESS_CLIENT_SECRET;
  const requestHeaders: Record<string, string> = {};
  if (cfAccessClientId && cfAccessClientSecret) {
    requestHeaders["CF-Access-Client-Id"] = cfAccessClientId;
    requestHeaders["CF-Access-Client-Secret"] = cfAccessClientSecret;
  }

  let preview: TwoOriginPreviewHandle | null = null;
  let webOrigin = (options.siteUrl ?? manifest.urls.siteUrl).replace(/\/+$/, "");
  let mediaOrigin = (options.mediaBaseUrl ?? manifest.urls.mediaBaseUrl).replace(/\/+$/, "");

  if (options.spawnLocal) {
    preview = await startTwoOriginPreviewServers({
      repoRoot,
      releaseId,
      mediaRoot: options.mediaRoot,
      host: "127.0.0.1",
      webPort: 0,
      mediaPort: 0,
    });
    webOrigin = preview.webOrigin;
    mediaOrigin = preview.mediaOrigin;
  } else if (!webOrigin) {
    throw new Error("Missing SITE_URL or --spawn-local for release:verify");
  }

  const builtMediaOrigin = manifest.urls.mediaBaseUrl.replace(/\/+$/, "");
  const mapMediaUrl = (rawUrl: string): string => {
    if (rawUrl.startsWith("http://") || rawUrl.startsWith("https://")) {
      if (builtMediaOrigin && rawUrl.startsWith(`${builtMediaOrigin}/`) && mediaOrigin) {
        return `${mediaOrigin}${rawUrl.slice(builtMediaOrigin.length)}`;
      }
      return rawUrl;
    }
    if (rawUrl.startsWith("/media/") && mediaOrigin) {
      return `${mediaOrigin}${rawUrl}`;
    }
    if (rawUrl.startsWith("/")) {
      return `${webOrigin}${rawUrl}`;
    }
    return `${webOrigin}/${rawUrl}`;
  };

  const checks: HttpCheckRecord[] = [];
  const checkHttp = async (
    url: string,
    expectedStatus: number,
    validate?: (body: string, hdrs: Headers) => string | undefined,
    extraHeaders?: Record<string, string>,
  ): Promise<{ body: string; headers: Headers; ok: boolean }> => {
    const res = await fetch(url, {
      headers: { ...requestHeaders, ...extraHeaders },
      redirect: "manual",
    });
    const hdrs = res.headers;
    const ct = hdrs.get("content-type") ?? "";
    const cc = hdrs.get("cache-control") ?? "";
    const body =
      ct.startsWith("image/") || ct === "application/wasm" || url.endsWith(".pagefind")
        ? ""
        : await res.text();
    let note: string | undefined;
    const loc = hdrs.get("location") ?? "";
    let ok = res.status === expectedStatus;
    if ((res.status === 302 || res.status === 303) && /cloudflareaccess\.com/i.test(loc)) {
      ok = false;
      note = "Redirected to Cloudflare Access login. Provide CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET.";
    } else if (ok && validate) {
      note = validate(body, hdrs);
      if (note) ok = false;
    }
    checks.push({
      url,
      expectedStatus,
      actualStatus: res.status,
      contentType: ct,
      cacheControl: cc,
      ok,
      ...(note ? { note } : {}),
    });
    return { body, headers: hdrs, ok };
  };

  try {
    // 1. Core HTML routes, genuine 404, security headers, SEO, and Pagefind
    await checkHttp(`${webOrigin}/`, 200, (body, hdrs) => {
      if (!body.includes('lang="es"')) return "Missing lang=es on home";
      if (!body.includes("<meta name=\"description\"")) return "Missing meta description";
      if (hdrs.get("x-content-type-options") !== "nosniff") return "Missing nosniff header";
      if (!hdrs.get("content-security-policy")) return "Missing CSP header";
      return undefined;
    });
    await checkHttp(`${webOrigin}/non-existent-route-phase5-404-check/`, 404, (body) => {
      if (!body.includes("Página no encontrada")) return "404 page missing Spanish fallback text";
      return undefined;
    });
    await checkHttp(`${webOrigin}/robots.txt`, 200, (_body, hdrs) =>
      hdrs.get("content-type")?.includes("text/plain") ? undefined : "Unexpected robots.txt Content-Type",
    );
    await checkHttp(`${webOrigin}/sitemap-index.xml`, 200, (body) =>
      body.includes("sitemap") ? undefined : "Invalid sitemap-index.xml",
    );
    await checkHttp(`${webOrigin}/llms.txt`, 200);
    await checkHttp(`${webOrigin}/llms/`, 200, (body, hdrs) => {
      if (!hdrs.get("content-type")?.includes("text/html")) return "Expected text/html on /llms/";
      if (!body.includes("/llms.txt")) return "Missing /llms.txt reference on /llms/";
      return undefined;
    });
    await checkHttp(`${webOrigin}/search/`, 200);
    await checkHttp(`${webOrigin}/diagnostics-hub/`, 200);
    await checkHttp(`${webOrigin}/about/`, 200);
    await checkHttp(`${webOrigin}/about/methodology/`, 200, (body) => {
      if (!body.includes("extractionStatus") || !body.includes("verificationStatus")) {
        return "Methodology page missing dual status documentation";
      }
      return undefined;
    });
    await checkHttp(`${webOrigin}/technical-index/`, 200);
    await checkHttp(`${webOrigin}/pagefind/pagefind.js`, 200);
    const pagefindEntryCheck = await checkHttp(`${webOrigin}/pagefind/pagefind-entry.json`, 200);
    if (pagefindEntryCheck.ok) {
      try {
        const entryParsed = JSON.parse(pagefindEntryCheck.body) as { languages?: Record<string, unknown> };
        if (entryParsed.languages?.es) {
          await checkHttp(`${webOrigin}/pagefind/wasm.es.pagefind`, 200, (_b, hdrs) => {
            if (!hdrs.get("cache-control")?.includes("max-age=3600")) {
              return `Expected Pagefind Cache-Control max-age=3600, got ${hdrs.get("cache-control")}`;
            }
            return undefined;
          });
        }
      } catch {
        // pagefind-entry.json parse failure handled on follow-up if needed
      }
    }

    // 2. JSON/JSONL indices and HTTP-resolvable technical index & chunk links
    await checkHttp(`${webOrigin}/index/documents.json`, 200, (b, hdrs) => {
      JSON.parse(b);
      if (hdrs.get("access-control-allow-origin") !== "*") return "Expected ACAO: * on /index/documents.json";
      return undefined;
    });
    await checkHttp(`${webOrigin}/index/search-catalog.json`, 200, (b, hdrs) => {
      JSON.parse(b);
      if (hdrs.get("access-control-allow-origin") !== "*") return "Expected ACAO: * on search-catalog.json";
      return undefined;
    });
    await checkHttp(`${webOrigin}/index/sections.jsonl`, 200, (b, hdrs) => {
      if (!b.trim()) return "Empty sections.jsonl";
      if (hdrs.get("access-control-allow-origin") !== "*") return "Expected ACAO: * on sections.jsonl";
      return undefined;
    });
    const chunksIdxCheck = await checkHttp(`${webOrigin}/index/chunks.jsonl`, 200, (b, hdrs) => {
      if (!b.trim()) return "Empty chunks.jsonl";
      if (hdrs.get("access-control-allow-origin") !== "*") return "Expected ACAO: * on chunks.jsonl";
      return undefined;
    });
    if (chunksIdxCheck.ok) {
      const firstChunkLine = chunksIdxCheck.body.split(/\r?\n/).find(Boolean);
      if (firstChunkLine) {
        const firstChunk = JSON.parse(firstChunkLine) as { markdownUrl?: string };
        if (firstChunk.markdownUrl) {
          await checkHttp(`${webOrigin}${firstChunk.markdownUrl}`, 200, (b, h) => {
            if (!h.get("content-type")?.includes("markdown")) return `Expected markdown Content-Type, got ${h.get("content-type")}`;
            if (!b.includes("---") || !b.includes("extractionStatus:") || !b.includes("verificationStatus:")) {
              return "Chunk Markdown missing dual status YAML frontmatter";
            }
            return undefined;
          });
        }
      }
    }
    await checkHttp(`${webOrigin}/index/figures.jsonl`, 200, (_b, hdrs) =>
      hdrs.get("access-control-allow-origin") === "*" ? undefined : "Expected ACAO: * on figures.jsonl",
    );
    await checkHttp(`${webOrigin}/index/tables.jsonl`, 200, (_b, hdrs) =>
      hdrs.get("access-control-allow-origin") === "*" ? undefined : "Expected ACAO: * on tables.jsonl",
    );
    await checkHttp(`${webOrigin}/index/technical/manifest.json`, 200);
    const dtcCheck = await checkHttp(`${webOrigin}/index/technical/obd1_dtc.jsonl`, 200, (b, hdrs) => {
      if (!hdrs.get("content-type")?.includes("ndjson")) {
        return `Expected application/x-ndjson, got ${hdrs.get("content-type")}`;
      }
      if (hdrs.get("access-control-allow-origin") !== "*") {
        return `Expected ACAO: * on obd1_dtc.jsonl, got ${hdrs.get("access-control-allow-origin")}`;
      }
      if (!b.trim()) return "Empty obd1_dtc.jsonl";
      return undefined;
    });

    if (manifest.counts.sections > manifest.counts.technicalRecords && manifest.environment !== "production-public" && manifest.profile !== "public") {
      // Check manuals, pages, figures, tables, and sample two-origin WebP/PNG media URLs
      await checkHttp(`${webOrigin}/manuals/`, 200);
      await checkHttp(`${webOrigin}/manuals/ford-training-es/`, 200);
      await checkHttp(`${webOrigin}/manuals/ford-workshop-es/`, 200);
      await checkHttp(`${webOrigin}/manuals/haynes/`, 200);

      const fig60Res = await checkHttp(
        `${webOrigin}/manuals/ford-training-es/04-control-electronico-pcm-sensores-y-diagrama-completo-fig-60/04-gestion-electronica-pcm-y-fig60/`,
        200,
        (body) => {
          if (!body.includes('id="page-p0060"')) return "Missing #page-p0060 anchor";
          if (!body.includes("Extracción") || !body.includes("Verificación")) {
            return "Missing dual Extracción/Verificación indicators on manual page";
          }
          return undefined;
        },
      );
      void fig60Res;

      const pagesIdx = await checkHttp(`${webOrigin}/index/pages.jsonl`, 200);
      const pageLines = pagesIdx.body.split(/\r?\n/).filter(Boolean);
      const samplePages = pageLines
        .slice(0, 3)
        .concat(pageLines.slice(-2))
        .map((l) => JSON.parse(l) as { pageWebUrl?: string; pageMasterUrl?: string; markdownSectionUrl?: string });

      for (const sp of samplePages) {
        if (sp.markdownSectionUrl) {
          await checkHttp(`${webOrigin}${sp.markdownSectionUrl}`, 200, (b, h) =>
            h.get("content-type")?.includes("markdown") && b.includes("---") ? undefined : "Invalid Markdown response",
          );
        }
        if (sp.pageWebUrl) {
          await checkHttp(
            mapMediaUrl(sp.pageWebUrl),
            200,
            (_b, h) => {
              if (!h.get("content-type")?.includes("image/webp")) return `Expected image/webp, got ${h.get("content-type")}`;
              if (!h.get("cache-control")?.includes("immutable")) return "Expected immutable Cache-Control on WebP";
              const acao = h.get("access-control-allow-origin") ?? "";
              if (acao !== "*" && acao !== webOrigin) {
                return `Unexpected media CORS ACAO '${acao}' for Origin '${webOrigin}'`;
              }
              return undefined;
            },
            { Origin: webOrigin },
          );
        }
        if (sp.pageMasterUrl) {
          await checkHttp(
            mapMediaUrl(sp.pageMasterUrl),
            200,
            (_b, h) => {
              if (!h.get("content-type")?.includes("image/png")) return `Expected image/png, got ${h.get("content-type")}`;
              if (!h.get("cache-control")?.includes("immutable")) return "Expected immutable Cache-Control on PNG master";
              const acao = h.get("access-control-allow-origin") ?? "";
              if (acao !== "*" && acao !== webOrigin) {
                return `Unexpected master PNG CORS ACAO '${acao}' for Origin '${webOrigin}'`;
              }
              return undefined;
            },
            { Origin: webOrigin },
          );
        }
      }

      // Check resolved technical index evidenceAssets URLs via HTTP
      const dtcRows = dtcCheck.body
        .split(/\r?\n/)
        .filter(Boolean)
        .map(
          (l) =>
            JSON.parse(l) as {
              webUrl?: string;
              evidenceAssets?: Array<{ kind: string; webUrl?: string; masterUrl?: string; sectionUrl?: string }>;
            },
        );
      for (const row of dtcRows.slice(0, 3)) {
        if (row.webUrl) {
          await checkHttp(`${webOrigin}${row.webUrl.split("#")[0]}`, 200);
        }
        for (const asset of (row.evidenceAssets ?? []).slice(0, 2)) {
          if (asset.webUrl) await checkHttp(mapMediaUrl(asset.webUrl), 200);
          if (asset.masterUrl) await checkHttp(mapMediaUrl(asset.masterUrl), 200);
          if (asset.sectionUrl) await checkHttp(`${webOrigin}${asset.sectionUrl.split("#")[0]}`, 200);
        }
      }
    }

    const passedChecks = checks.filter((c) => c.ok).length;
    const failedChecks = checks.length - passedChecks;
    const report: ReleaseVerifyReport = {
      releaseId,
      webOrigin,
      mediaOrigin: mediaOrigin || webOrigin,
      totalChecks: checks.length,
      passedChecks,
      failedChecks,
      checks,
      ok: failedChecks === 0,
    };

    if (!options.spawnLocal && report.ok) {
      manifest.deployment.verifiedOk = true;
      manifest.deployment.verifiedAt = new Date().toISOString();
      await writeJsonAtomic(`${releaseDir}/release-manifest.json`, manifest);
    }

    console.log(
      `[verify] HTTP checks against ${webOrigin} + ${mediaOrigin || webOrigin}: ${passedChecks}/${checks.length} passed (${failedChecks} failed).`,
    );
    return report;
  } finally {
    if (preview) {
      await preview.close();
    }
  }
}
