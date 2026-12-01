import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import {
  ReleaseManifestSchema,
  type ReleaseEnvironment,
  type ReleaseIndexingPolicy,
  type ReleaseManifest,
} from "@probe/core";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import { loadExportProfilesConfig, loadSourceRegistry } from "../shared.js";

export const WORKERS_STATIC_MAX_FILES = 20_000;
export const WORKERS_STATIC_MAX_FILE_BYTES = 25 * 1024 * 1024;

export interface ResolvedReleaseConfig {
  repoRoot: string;
  profile: string;
  environment: ReleaseEnvironment;
  indexingPolicy: ReleaseIndexingPolicy;
  mediaVersioning: "none" | "content-hash";
  siteUrl: string;
  mediaBaseUrl: string;
  cloudflareAccountId: string;
  cloudflareProjectName: string;
  r2BucketName: string;
  rcloneRemoteName: string;
  transfers: number;
  checkers: number;
  retries: number;
}

export type HeaderOperation =
  | { op: "set"; name: string; value: string }
  | { op: "unset"; name: string };

export interface HeaderRule {
  pattern: string;
  headers: Record<string, string>;
  operations: HeaderOperation[];
}

export function parseDotEnv(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}

export function loadOptionalEnvFile(envFilePath: string): Record<string, string> {
  if (!fs.existsSync(envFilePath)) return {};
  return parseDotEnv(fs.readFileSync(envFilePath, "utf8"));
}

export function isLocalOrProvisionalUrl(rawUrl: string): boolean {
  const clean = rawUrl.trim().toLowerCase();
  if (!clean) return true;
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    return true;
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(?:1[6-9]|2\d|3[01])\./.test(host) ||
    host.endsWith(".example") ||
    host.endsWith(".example.com") ||
    host.endsWith(".invalid") ||
    host.endsWith(".local") ||
    host.endsWith(".test") ||
    host.endsWith(".internal") ||
    host.includes("replace-with")
  ) {
    return true;
  }
  return false;
}

export function isR2DevUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl.trim()).hostname.toLowerCase();
    return host.endsWith(".r2.dev") || host === "r2.dev";
  } catch {
    return false;
  }
}

export async function resolveReleaseConfig(options: {
  repoRoot?: string;
  envFile?: string;
  profile?: string;
  environment?: ReleaseEnvironment;
  indexingPolicy?: ReleaseIndexingPolicy;
  mediaVersioning?: "none" | "content-hash";
  siteUrl?: string;
  mediaBaseUrl?: string;
  workerName?: string;
  r2BucketName?: string;
  rcloneRemoteName?: string;
  transfers?: number;
  checkers?: number;
  retries?: number;
} = {}): Promise<ResolvedReleaseConfig> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const envFromFile = loadOptionalEnvFile(
    options.envFile ?? path.join(repoRoot, ".env"),
  );
  const readEnv = (key: string): string | undefined => {
    const proc = process.env[key];
    if (proc !== undefined && proc !== "") return proc;
    const fromFile = envFromFile[key];
    return fromFile !== undefined && fromFile !== "" ? fromFile : undefined;
  };

  const profilesCfg = await loadExportProfilesConfig(repoRoot);
  const profile = options.profile ?? readEnv("PROBE_PROFILE") ?? "complete";
  const spec = profilesCfg.profiles[profile];
  if (!spec) {
    throw new Error(
      `Invalid export profile '${profile}'. Available: ${Object.keys(profilesCfg.profiles).join(", ")}`,
    );
  }

  const rawEnv = options.environment ?? readEnv("PROBE_ENV") ?? "local-preview";
  const validEnvs: ReleaseEnvironment[] = [
    "local-preview",
    "staging",
    "production-access",
    "production-public",
  ];
  if (!validEnvs.includes(rawEnv as ReleaseEnvironment)) {
    throw new Error(`Invalid PROBE_ENV '${rawEnv}'. Expected one of: ${validEnvs.join(", ")}`);
  }
  const environment = rawEnv as ReleaseEnvironment;

  const siteUrl = (
    options.siteUrl ??
    readEnv("SITE_URL") ??
    (environment === "local-preview" ? "http://127.0.0.1:4321" : "")
  ).replace(/\/+$/, "");

  const mediaBaseUrl = (
    options.mediaBaseUrl ??
    readEnv("PUBLIC_MEDIA_BASE_URL") ??
    (spec.mediaBaseUrl || undefined) ??
    (environment === "local-preview" && spec.includeCorpusManuals ? "http://127.0.0.1:4322" : "")
  ).replace(/\/+$/, "");

  const rawIndexing = options.indexingPolicy ?? readEnv("PROBE_INDEXING_POLICY");
  const indexingPolicy: ReleaseIndexingPolicy =
    rawIndexing === "allow" && !isLocalOrProvisionalUrl(siteUrl) ? "allow" : "noindex";

  const rawVersioning =
    options.mediaVersioning ??
    readEnv("PROBE_MEDIA_VERSIONING") ??
    spec.mediaVersioning ??
    "none";
  const mediaVersioning = rawVersioning === "content-hash" ? "content-hash" : "none";

  return {
    repoRoot,
    profile,
    environment,
    indexingPolicy,
    mediaVersioning,
    siteUrl,
    mediaBaseUrl,
    cloudflareAccountId: readEnv("CLOUDFLARE_ACCOUNT_ID") ?? "",
    cloudflareProjectName:
      options.workerName ?? readEnv("CLOUDFLARE_PROJECT_NAME") ?? "probe-archive",
    r2BucketName: options.r2BucketName ?? readEnv("R2_BUCKET_NAME") ?? "probe-archive-media",
    rcloneRemoteName: options.rcloneRemoteName ?? readEnv("RCLONE_REMOTE_NAME") ?? "r2-probe",
    transfers: options.transfers ?? Number.parseInt(readEnv("R2_UPLOAD_TRANSFERS") ?? "16", 10),
    checkers: options.checkers ?? Number.parseInt(readEnv("R2_UPLOAD_CHECKERS") ?? "32", 10),
    retries: options.retries ?? 5,
  };
}

export async function assertReleaseConfigSafe(
  cfg: ResolvedReleaseConfig,
  flags: { allowLocalUrls?: boolean; allowReduced?: boolean } = {},
): Promise<string[]> {
  const warnings: string[] = [];
  const profilesCfg = await loadExportProfilesConfig(cfg.repoRoot);
  const spec = profilesCfg.profiles[cfg.profile]!;
  const isProd =
    cfg.environment === "production-access" || cfg.environment === "production-public";

  if (!cfg.siteUrl) {
    throw new Error("SITE_URL must be configured before preparing or deploying a release.");
  }

  if (isProd && !flags.allowLocalUrls) {
    if (isLocalOrProvisionalUrl(cfg.siteUrl)) {
      throw new Error(
        `Refusing production release (${cfg.environment}) with provisional or local SITE_URL '${cfg.siteUrl}'. Pass a real custom domain or --allow-local-urls for explicit local simulation.`,
      );
    }
    if (!cfg.siteUrl.startsWith("https://")) {
      throw new Error(
        `Production SITE_URL must use https://, got '${cfg.siteUrl}'.`,
      );
    }
    if (spec.includeCorpusManuals && !cfg.mediaBaseUrl) {
      throw new Error(
        `Production release with corpus manuals requires PUBLIC_MEDIA_BASE_URL pointing to a dedicated R2 custom media domain.`,
      );
    }
    if (cfg.mediaBaseUrl && isLocalOrProvisionalUrl(cfg.mediaBaseUrl)) {
      throw new Error(
        `Refusing production release (${cfg.environment}) with provisional or local PUBLIC_MEDIA_BASE_URL '${cfg.mediaBaseUrl}'.`,
      );
    }
    if (cfg.mediaBaseUrl && isR2DevUrl(cfg.mediaBaseUrl)) {
      throw new Error(
        `Refusing production release with r2.dev domain '${cfg.mediaBaseUrl}'. Attach a Cloudflare R2 Custom Domain instead.`,
      );
    }
    if (cfg.mediaBaseUrl && !cfg.mediaBaseUrl.startsWith("https://")) {
      throw new Error(
        `Production PUBLIC_MEDIA_BASE_URL must use https://, got '${cfg.mediaBaseUrl}'.`,
      );
    }
  } else if (isLocalOrProvisionalUrl(cfg.siteUrl) && isProd) {
    warnings.push(`Bypassed production URL guard with --allow-local-urls (${cfg.siteUrl}).`);
  }

  if (isProd && !spec.includeCorpusManuals && !flags.allowReduced) {
    throw new Error(
      `Refusing production release with reduced profile '${cfg.profile}' (includeCorpusManuals=false). Production documentary releases default to full functional parity ('complete'). Pass --allow-reduced only if intentionally deploying curated-only.`,
    );
  }

  if (cfg.environment === "production-public" && spec.includeCorpusManuals) {
    const registry = await loadSourceRegistry(cfg.repoRoot);
    const nonPublicSources = registry.sources.filter(
      (s) =>
        (!spec.includeSourceIds || spec.includeSourceIds.includes(s.sourceId)) &&
        !spec.excludeSourceIds.includes(s.sourceId) &&
        s.publicationStatus !== "public",
    );
    if (nonPublicSources.length > 0) {
      throw new Error(
        `Refusing 'production-public' deployment including non-public copyrighted sources (${nonPublicSources.map((s) => `${s.sourceId}:${s.publicationStatus}`).join(", ")}). Use 'production-access' (Cloudflare Access authenticated) or 'public' curated profile.`,
      );
    }
  }

  if (spec.includeCorpusManuals && cfg.mediaVersioning !== "content-hash") {
    warnings.push(
      `mediaVersioning is '${cfg.mediaVersioning}'; 'content-hash' is strongly recommended for immutable R2 caching and safe rollback.`,
    );
  }

  if (cfg.environment === "production-access" && cfg.indexingPolicy === "allow") {
    warnings.push(
      "production-access deployment usually keeps PROBE_INDEXING_POLICY=noindex behind Cloudflare Access.",
    );
  }

  return warnings;
}

export async function walkDirRecursive(dir: string): Promise<string[]> {
  if (!fs.existsSync(dir)) return [];
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  const out = await Promise.all(
    entries.map((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return walkDirRecursive(full);
      if (entry.isFile()) return [full];
      return [];
    }),
  );
  return out.flat().sort();
}

export function getReleasesRoot(repoRoot: string = DEFAULT_REPO_ROOT): string {
  return path.join(repoRoot, "workspace", "releases");
}

export async function listRetainedReleases(
  repoRoot: string = DEFAULT_REPO_ROOT,
): Promise<ReleaseManifest[]> {
  const releasesRoot = getReleasesRoot(repoRoot);
  if (!fs.existsSync(releasesRoot)) return [];
  const dirs = await fsp.readdir(releasesRoot, { withFileTypes: true });
  const manifests: ReleaseManifest[] = [];
  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    const manifestPath = path.join(releasesRoot, d.name, "release-manifest.json");
    if (!fs.existsSync(manifestPath)) continue;
    const parsed = ReleaseManifestSchema.parse(
      JSON.parse(await fsp.readFile(manifestPath, "utf8")),
    );
    manifests.push(parsed);
  }
  return manifests.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function resolveReleaseDir(
  repoRoot: string = DEFAULT_REPO_ROOT,
  releaseId?: string,
): Promise<{ releaseId: string; releaseDir: string; manifest: ReleaseManifest }> {
  const releasesRoot = getReleasesRoot(repoRoot);
  let targetId = releaseId;
  if (!targetId) {
    const latestFile = path.join(releasesRoot, "latest.json");
    if (fs.existsSync(latestFile)) {
      const latest = JSON.parse(await fsp.readFile(latestFile, "utf8")) as {
        latestReleaseId?: string;
      };
      targetId = latest.latestReleaseId;
    }
  }
  if (!targetId) {
    const all = await listRetainedReleases(repoRoot);
    targetId = all[0]?.releaseId;
  }
  if (!targetId) {
    throw new Error("No prepared releases found under workspace/releases/. Run release:prepare first.");
  }
  const releaseDir = path.join(releasesRoot, targetId);
  const manifestPath = path.join(releaseDir, "release-manifest.json");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing release manifest at ${manifestPath}`);
  }
  const manifest = ReleaseManifestSchema.parse(
    JSON.parse(await fsp.readFile(manifestPath, "utf8")),
  );
  return { releaseId: targetId, releaseDir, manifest };
}

export function parseCloudflareHeadersFile(raw: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  let current: HeaderRule | null = null;

  for (const rawLine of raw.split(/\r?\n/)) {
    const stripped = rawLine.trim();
    if (!stripped || stripped.startsWith("#")) continue;
    if (/^\s+/.test(rawLine) && current) {
      if (stripped.startsWith("!")) {
        const unsetName = stripped.slice(1).trim();
        if (unsetName) {
          current.operations.push({ op: "unset", name: unsetName });
        }
        continue;
      }
      const colonIdx = stripped.indexOf(":");
      if (colonIdx > 0) {
        const key = stripped.slice(0, colonIdx).trim();
        const val = stripped.slice(colonIdx + 1).trim();
        current.headers[key] = val;
        current.operations.push({ op: "set", name: key, value: val });
      }
    } else {
      current = { pattern: stripped, headers: {}, operations: [] };
      rules.push(current);
    }
  }
  return rules;
}

/**
 * Evaluate Cloudflare `_headers` rules faithfully: multiple matching rules append values
 * with `, ` unless detached first via `! Header-Name`.
 */
export function evaluateCloudflareHeaders(
  rules: HeaderRule[],
  pathname: string,
  defaultMimeType?: string,
): Record<string, string> {
  const custom = new Map<string, { name: string; value: string }>();
  let defaultContentTypeCleared = false;

  for (const rule of rules) {
    if (!matchCloudflareHeaderPattern(rule.pattern, pathname)) continue;
    for (const op of rule.operations) {
      const lower = op.name.toLowerCase();
      if (op.op === "unset") {
        custom.delete(lower);
        if (lower === "content-type") {
          defaultContentTypeCleared = true;
        }
      } else {
        if (lower === "content-type") {
          defaultContentTypeCleared = false;
        }
        const existing = custom.get(lower);
        if (existing) {
          existing.value = `${existing.value}, ${op.value}`;
        } else {
          custom.set(lower, { name: op.name, value: op.value });
        }
      }
    }
  }

  const out: Record<string, string> = {};
  if (defaultMimeType && !defaultContentTypeCleared && !custom.has("content-type")) {
    out["Content-Type"] = defaultMimeType;
  }
  for (const entry of custom.values()) {
    out[entry.name] = entry.value;
  }
  return out;
}

export function matchCloudflareHeaderPattern(pattern: string, requestPathname: string): boolean {
  if (pattern === requestPathname) return true;
  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`).test(requestPathname);
}

export function redactSecrets(input: string): string {
  return input
    .replace(/(CLOUDFLARE_API_TOKEN\s*[:=]\s*)([^\s'"]+)/gi, "$1[REDACTED]")
    .replace(/(AWS_SECRET_ACCESS_KEY\s*[:=]\s*)([^\s'"]+)/gi, "$1[REDACTED]")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/g, "$1[REDACTED]");
}
