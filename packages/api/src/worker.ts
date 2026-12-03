import { RetrievalBundleManifestSchema } from "@probe/core";
import { ProbeRetrievalService, RetrievalBundleSchema, type RetrievalBundle } from "@probe/retrieval";
import { createApiApp } from "./app.js";
import {
  assertApiAccessPolicySafe,
  type ApiAccessMode,
  type SecurityPolicy,
} from "./security.js";

export interface WorkerEnv {
  ASSETS?: {
    fetch(request: Request): Promise<Response>;
  };
  PROBE_API_ACCESS_MODE?: ApiAccessMode;
  PROBE_API_BEARER_TOKEN?: string;
  PROBE_API_CF_ACCESS_CLIENT_ID?: string;
  PROBE_API_CF_ACCESS_CLIENT_SECRET?: string;
  PROBE_API_ORIGIN_SHARED_SECRET?: string;
  PROBE_API_TRUST_PROXY_HEADERS?: string;
  PROBE_API_VALIDATE_BUNDLE?: string;
  PROBE_API_CORS_ORIGINS?: string;
  PROBE_API_PUBLIC_URL?: string;
  PROBE_API_RATE_LIMIT_MAX?: string;
  PROBE_API_RATE_LIMIT_WINDOW_MS?: string;
}

let cachedApp: ReturnType<typeof createApiApp> | null = null;
let loadPromise: Promise<ReturnType<typeof createApiApp>> | null = null;

export function createWorkerAppFromBundle(
  bundle: RetrievalBundle,
  env: WorkerEnv = {},
): ReturnType<typeof createApiApp> {
  RetrievalBundleManifestSchema.parse(bundle.manifest);
  const parsed = env.PROBE_API_VALIDATE_BUNDLE === "true" ? RetrievalBundleSchema.parse(bundle) : bundle;
  const service = new ProbeRetrievalService(parsed);
  const manifest = service.getManifest();
  const accessMode: ApiAccessMode =
    env.PROBE_API_ACCESS_MODE ??
    (manifest.hasRestrictedSources ? "cloudflare-access" : "open");

  const policy: SecurityPolicy = {
    accessMode,
    bearerToken: env.PROBE_API_BEARER_TOKEN,
    cfAccessClientId: env.PROBE_API_CF_ACCESS_CLIENT_ID,
    cfAccessClientSecret: env.PROBE_API_CF_ACCESS_CLIENT_SECRET,
    originSharedSecret: env.PROBE_API_ORIGIN_SHARED_SECRET,
    trustProxyHeaders: env.PROBE_API_TRUST_PROXY_HEADERS !== "false",
    corsAllowedOrigins: (env.PROBE_API_CORS_ORIGINS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  };

  assertApiAccessPolicySafe({
    hasRestrictedSources: manifest.hasRestrictedSources,
    host: "0.0.0.0",
    policy,
  });

  return createApiApp({
    service,
    securityPolicy: policy,
    rateLimit: {
      maxRequests: env.PROBE_API_RATE_LIMIT_MAX
        ? Number.parseInt(env.PROBE_API_RATE_LIMIT_MAX, 10)
        : 120,
      windowMs: env.PROBE_API_RATE_LIMIT_WINDOW_MS
        ? Number.parseInt(env.PROBE_API_RATE_LIMIT_WINDOW_MS, 10)
        : 60_000,
    },
    runtimeName: "cloudflare-workers",
    serverUrl: env.PROBE_API_PUBLIC_URL ?? manifest.urls.apiUrl ?? "https://api.probearchive.org",
  });
}

async function getOrInitApp(env: WorkerEnv): Promise<ReturnType<typeof createApiApp>> {
  if (cachedApp) return cachedApp;
  if (!loadPromise) {
    loadPromise = (async () => {
      if (!env.ASSETS) {
        throw new Error("Missing ASSETS binding containing retrieval-bundle.json");
      }
      const res = await env.ASSETS.fetch(new Request("https://internal.local/retrieval-bundle.json"));
      if (!res.ok) {
        throw new Error(`Failed to fetch retrieval-bundle.json from ASSETS (${res.status})`);
      }
      const raw = (await res.json()) as RetrievalBundle;
      cachedApp = createWorkerAppFromBundle(raw, env);
      return cachedApp;
    })().catch((err) => {
      loadPromise = null;
      throw err;
    });
  }
  return loadPromise;
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const app = await getOrInitApp(env);
    return app.handleRequest(request);
  },
};
