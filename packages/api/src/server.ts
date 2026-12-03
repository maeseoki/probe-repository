import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  RetrievalBundleManifestSchema,
  type RetrievalBundleManifest,
} from "@probe/core";
import {
  ProbeRetrievalService,
  RetrievalBundleSchema,
  type RetrievalBundle,
} from "@probe/retrieval";
import { MAX_POST_BODY_BYTES } from "./contracts.js";
import { createApiApp } from "./app.js";
import { emitStructuredLog } from "./logger.js";
import {
  assertApiAccessPolicySafe,
  detectUnsafeUrlOrInput,
  type ApiAccessMode,
  type SecurityPolicy,
} from "./security.js";

export interface NodeApiServerOptions {
  bundlePath?: string;
  bundleDir?: string;
  releaseId?: string;
  host?: string;
  port?: number;
  accessMode?: ApiAccessMode;
  bearerToken?: string;
  cfAccessClientId?: string;
  cfAccessClientSecret?: string;
  originSharedSecret?: string;
  trustProxyHeaders?: boolean;
  corsAllowedOrigins?: string[];
  rateLimitWindowMs?: number;
  rateLimitMax?: number;
  serverUrl?: string;
  quietLogs?: boolean;
}

export interface RunningNodeApiServer {
  origin: string;
  host: string;
  port: number;
  releaseId: string;
  profile: string;
  coldStartMs: number;
  app: ReturnType<typeof createApiApp>;
  close: () => Promise<void>;
}

function findDefaultRepoRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, "../../..");
}

export function resolveBundleFilePath(options: {
  bundlePath?: string;
  bundleDir?: string;
  releaseId?: string;
}): string {
  if (options.bundlePath) return path.resolve(options.bundlePath);
  if (options.bundleDir) {
    const json = path.join(options.bundleDir, "retrieval-bundle.json");
    const gz = path.join(options.bundleDir, "retrieval-bundle.json.gz");
    if (fs.existsSync(json)) return json;
    if (fs.existsSync(gz)) return gz;
    throw new Error(`No retrieval-bundle.json(.gz) found in ${options.bundleDir}`);
  }
  const repoRoot = findDefaultRepoRoot();
  const bundlesRoot = path.join(repoRoot, "workspace", "api-bundles");
  if (options.releaseId) {
    return resolveBundleFilePath({ bundleDir: path.join(bundlesRoot, options.releaseId) });
  }
  const latestReleasePath = path.join(repoRoot, "workspace", "releases", "latest.json");
  if (fs.existsSync(latestReleasePath)) {
    const latest = JSON.parse(fs.readFileSync(latestReleasePath, "utf8")) as { latestReleaseId?: string };
    if (latest.latestReleaseId && fs.existsSync(path.join(bundlesRoot, latest.latestReleaseId))) {
      return resolveBundleFilePath({ bundleDir: path.join(bundlesRoot, latest.latestReleaseId) });
    }
  }
  if (!fs.existsSync(bundlesRoot)) {
    throw new Error(`No API bundle directory found at ${bundlesRoot}. Run \`pnpm api:build-bundle\` first.`);
  }
  const candidates = fs
    .readdirSync(bundlesRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
    .reverse();
  for (const name of candidates) {
    const dir = path.join(bundlesRoot, name);
    if (fs.existsSync(path.join(dir, "retrieval-bundle.json")) || fs.existsSync(path.join(dir, "retrieval-bundle.json.gz"))) {
      return resolveBundleFilePath({ bundleDir: dir });
    }
  }
  throw new Error(`No prepared API bundles found inside ${bundlesRoot}.`);
}

export async function loadRetrievalBundleFromFile(
  filePath: string,
  options: { deepValidate?: boolean } = {},
): Promise<RetrievalBundle> {
  const rawBuf = await fsp.readFile(filePath);
  const jsonBuf = filePath.endsWith(".gz") ? zlib.gunzipSync(rawBuf) : rawBuf;

  const shaPath = `${filePath.replace(/\.gz$/, "")}.sha256`;
  let verifiedSha = false;
  if (fs.existsSync(shaPath)) {
    const expectedLine = (await fsp.readFile(shaPath, "utf8")).trim().split(/\s+/)[0];
    const actualSha = crypto.createHash("sha256").update(jsonBuf).digest("hex");
    if (expectedLine && actualSha !== expectedLine) {
      throw new Error(`Integrity mismatch for ${filePath}: expected SHA-256 ${expectedLine}, got ${actualSha}`);
    }
    verifiedSha = Boolean(expectedLine);
  }

  const parsed = JSON.parse(jsonBuf.toString("utf8")) as RetrievalBundle;
  RetrievalBundleManifestSchema.parse(parsed.manifest);

  // Cross-check sibling retrieval-bundle-manifest.json when available
  const siblingManifestPath = path.join(path.dirname(filePath), "retrieval-bundle-manifest.json");
  if (fs.existsSync(siblingManifestPath)) {
    const siblingManifest = RetrievalBundleManifestSchema.parse(
      JSON.parse(await fsp.readFile(siblingManifestPath, "utf8")) as unknown,
    );
    if (
      siblingManifest.releaseId !== parsed.manifest.releaseId ||
      siblingManifest.bundleSha256 !== parsed.manifest.bundleSha256
    ) {
      throw new Error(
        `Integrity mismatch between ${filePath} and sibling retrieval-bundle-manifest.json (${parsed.manifest.releaseId} / ${parsed.manifest.bundleSha256}).`,
      );
    }
  }

  if (options.deepValidate || !verifiedSha) {
    return RetrievalBundleSchema.parse(parsed);
  }
  return parsed;
}

export async function startNodeApiServer(
  options: NodeApiServerOptions = {},
): Promise<RunningNodeApiServer> {
  const startT = performance.now();
  const bundleFile = resolveBundleFilePath({
    bundlePath: options.bundlePath ?? process.env.PROBE_API_BUNDLE_PATH,
    bundleDir: options.bundleDir ?? process.env.PROBE_API_BUNDLE_DIR,
    releaseId: options.releaseId ?? process.env.PROBE_API_RELEASE_ID,
  });

  const bundle = await loadRetrievalBundleFromFile(bundleFile);
  const service = new ProbeRetrievalService(bundle);
  const manifest = service.getManifest();

  const host = options.host ?? process.env.PROBE_API_HOST ?? "127.0.0.1";
  const port =
    options.port ??
    (process.env.PROBE_API_PORT ? Number.parseInt(process.env.PROBE_API_PORT, 10) : 4380);

  const envMode = process.env.PROBE_API_ACCESS_MODE as ApiAccessMode | undefined;
  const accessMode: ApiAccessMode =
    options.accessMode ??
    envMode ??
    (manifest.hasRestrictedSources ? "local-loopback" : "open");

  const corsRaw = process.env.PROBE_API_CORS_ORIGINS ?? "";
  const corsAllowedOrigins =
    options.corsAllowedOrigins ??
    corsRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

  const policy: SecurityPolicy = {
    accessMode,
    bearerToken: options.bearerToken ?? process.env.PROBE_API_BEARER_TOKEN,
    cfAccessClientId: options.cfAccessClientId ?? process.env.PROBE_API_CF_ACCESS_CLIENT_ID,
    cfAccessClientSecret:
      options.cfAccessClientSecret ?? process.env.PROBE_API_CF_ACCESS_CLIENT_SECRET,
    originSharedSecret:
      options.originSharedSecret ?? process.env.PROBE_API_ORIGIN_SHARED_SECRET,
    trustProxyHeaders:
      options.trustProxyHeaders ?? process.env.PROBE_API_TRUST_PROXY_HEADERS === "true",
    corsAllowedOrigins,
  };

  assertApiAccessPolicySafe({
    hasRestrictedSources: manifest.hasRestrictedSources,
    host,
    policy,
  });

  const startedAtMs = Date.now();
  const app = createApiApp({
    service,
    securityPolicy: policy,
    rateLimit: {
      windowMs:
        options.rateLimitWindowMs ??
        (process.env.PROBE_API_RATE_LIMIT_WINDOW_MS
          ? Number.parseInt(process.env.PROBE_API_RATE_LIMIT_WINDOW_MS, 10)
          : 60_000),
      maxRequests:
        options.rateLimitMax ??
        (process.env.PROBE_API_RATE_LIMIT_MAX
          ? Number.parseInt(process.env.PROBE_API_RATE_LIMIT_MAX, 10)
          : 120),
    },
    runtimeName: `node-${process.version}`,
    serverUrl: options.serverUrl ?? process.env.PROBE_API_PUBLIC_URL ?? manifest.urls.apiUrl,
    startedAtMs,
    logSink: options.quietLogs ? () => {} : (line) => console.log(line),
    getCpuUsageMs: () => {
      const u = process.cpuUsage();
      return (u.user + u.system) / 1000;
    },
    getMemoryUsageBytes: () => {
      const m = process.memoryUsage();
      return { rss: m.rss, heapUsed: m.heapUsed, external: m.external };
    },
  });

  const nodeServer = http.createServer(async (req, res) => {
    try {
      const rawReqUrl = req.url ?? "/";
      const unsafeRaw = detectUnsafeUrlOrInput(rawReqUrl);
      if (unsafeRaw) {
        res.statusCode = 400;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.end(
          JSON.stringify({
            error: {
              code: "UNSAFE_INPUT",
              message: unsafeRaw,
              releaseId: manifest.releaseId,
            },
          }),
        );
        return;
      }

      const reqHost = req.headers.host ?? `${host}:${port}`;
      const fullUrl = `http://${reqHost}${rawReqUrl}`;
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v === undefined) continue;
        if (Array.isArray(v)) {
          for (const item of v) headers.append(k, item);
        } else {
          headers.set(k, v);
        }
      }

      let bodyBytes: Uint8Array | undefined;
      if (req.method && !["GET", "HEAD", "OPTIONS"].includes(req.method.toUpperCase())) {
        const sendPayloadTooLarge = () => {
          if (res.writableEnded) return;
          res.statusCode = 413;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.setHeader("Cache-Control", "no-store");
          res.setHeader("X-Content-Type-Options", "nosniff");
          res.setHeader("X-Probe-Release-Id", manifest.releaseId);
          res.setHeader("Connection", "close");
          res.end(
            JSON.stringify({
              error: {
                code: "PAYLOAD_TOO_LARGE",
                message: `Request body exceeds ${MAX_POST_BODY_BYTES} bytes.`,
                releaseId: manifest.releaseId,
              },
            }),
            () => req.destroy(),
          );
        };

        const clHeader = req.headers["content-length"];
        if (typeof clHeader === "string") {
          const declared = Number.parseInt(clHeader, 10);
          if (!Number.isNaN(declared) && declared > MAX_POST_BODY_BYTES) {
            sendPayloadTooLarge();
            return;
          }
        }

        const chunks: Buffer[] = [];
        let total = 0;
        let tooLarge = false;
        await new Promise<void>((resolve, reject) => {
          req.on("data", (chunk: Buffer) => {
            total += chunk.length;
            if (total > MAX_POST_BODY_BYTES) {
              tooLarge = true;
              req.pause();
              resolve();
              return;
            }
            chunks.push(chunk);
          });
          req.on("end", () => resolve());
          req.on("error", (err) => {
            if (tooLarge) resolve();
            else reject(err);
          });
        });
        if (tooLarge) {
          sendPayloadTooLarge();
          return;
        }
        bodyBytes = Buffer.concat(chunks);
      }

      const webReq = new Request(fullUrl, {
        method: req.method ?? "GET",
        headers,
        body: bodyBytes ? Buffer.from(bodyBytes) : undefined,
      });

      const webRes = await app.handleRequest(webReq, {
        remoteAddress: req.socket.remoteAddress ?? undefined,
      });

      res.statusCode = webRes.status;
      webRes.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });
      if (req.method === "HEAD" || webRes.status === 204 || webRes.status === 304) {
        res.end();
        return;
      }
      const ab = await webRes.arrayBuffer();
      res.end(Buffer.from(ab));
    } catch {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: { code: "SERVER_ERROR", message: "Internal HTTP adapter failure" } }));
    }
  });

  nodeServer.headersTimeout = 10_000;
  nodeServer.requestTimeout = 15_000;
  nodeServer.keepAliveTimeout = 5_000;

  await new Promise<void>((resolve, reject) => {
    nodeServer.once("error", reject);
    nodeServer.listen(port, host, () => resolve());
  });

  const addr = nodeServer.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  const origin = `http://${host.includes(":") ? `[${host}]` : host}:${actualPort}`;
  const coldStartMs = Number((performance.now() - startT).toFixed(2));

  if (!options.quietLogs) {
    emitStructuredLog({
      ts: new Date().toISOString(),
      level: "info",
      event: "api_server_started",
      releaseId: manifest.releaseId,
      message: `Listening on ${origin} (profile=${manifest.profile}, accessMode=${accessMode}, coldStartMs=${coldStartMs})`,
    });
  }

  return {
    origin,
    host,
    port: actualPort,
    releaseId: manifest.releaseId,
    profile: manifest.profile,
    coldStartMs,
    app,
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        nodeServer.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

const invokedHref = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : "";
if (import.meta.url === invokedHref) {
  let serverHandle: RunningNodeApiServer | undefined;
  startNodeApiServer()
    .then((srv) => {
      serverHandle = srv;
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    });

  const shutdown = async () => {
    if (serverHandle) {
      await serverHandle.close();
    }
    process.exit(0);
  };
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
}
