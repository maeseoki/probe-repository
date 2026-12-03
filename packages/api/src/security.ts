export type ApiAccessMode = "open" | "local-loopback" | "bearer-token" | "cloudflare-access";

export interface SecurityPolicy {
  accessMode: ApiAccessMode;
  bearerToken?: string;
  cfAccessClientId?: string;
  cfAccessClientSecret?: string;
  originSharedSecret?: string;
  trustProxyHeaders?: boolean;
  corsAllowedOrigins: string[];
}

/**
 * Validates that a Cloudflare Access JWT assertion has 3 base64url segments,
 * decodes cleanly as JSON header/payload objects, and is not expired (when `exp` is present).
 * Upstream Cloudflare Zero Trust + tunnel/origin secret guarantee cryptographic verification.
 */
export function isStructurallyValidUnexpiredJwt(token: string): boolean {
  const parts = token.trim().split(".");
  if (parts.length !== 3 || parts.some((p) => p.length === 0 || !/^[A-Za-z0-9_-]+$/.test(p))) {
    return false;
  }
  try {
    const decodePart = (segment: string): unknown => {
      const padded =
        segment.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((segment.length + 3) % 4);
      const bin = atob(padded);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    };
    const header = decodePart(parts[0]!);
    const payload = decodePart(parts[1]!);
    if (!header || typeof header !== "object" || Array.isArray(header)) return false;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
    const exp = (payload as { exp?: unknown }).exp;
    if (typeof exp === "number" && exp * 1000 <= Date.now()) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    const x = i < ab.length ? ab[i]! : 0;
    const y = i < bb.length ? bb[i]! : 0;
    diff |= x ^ y;
  }
  return diff === 0;
}

export function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase().replace(/^\[|\]$/g, "");
  return (
    normalized === "127.0.0.1" ||
    normalized === "::1" ||
    normalized === "localhost" ||
    normalized.startsWith("127.")
  );
}

/**
 * Prevents exposing private_only documentary sources on non-loopback network interfaces without authentication.
 */
export function assertApiAccessPolicySafe(options: {
  hasRestrictedSources: boolean;
  host: string;
  policy: SecurityPolicy;
}): void {
  const { hasRestrictedSources, host, policy } = options;
  if (policy.accessMode === "bearer-token" && (!policy.bearerToken || policy.bearerToken.length < 16)) {
    throw new Error(
      "SECURITY ERROR: PROBE_API_ACCESS_MODE=bearer-token requires a non-empty token (>= 16 chars).",
    );
  }
  if (policy.accessMode === "cloudflare-access") {
    const hasServicePair =
      Boolean(policy.cfAccessClientId && policy.cfAccessClientId.trim().length > 0) &&
      Boolean(policy.cfAccessClientSecret && policy.cfAccessClientSecret.length >= 16);
    const hasOriginSecret = Boolean(policy.originSharedSecret && policy.originSharedSecret.length >= 16);
    if (!hasServicePair && !hasOriginSecret) {
      throw new Error(
        "SECURITY ERROR: PROBE_API_ACCESS_MODE=cloudflare-access requires PROBE_API_CF_ACCESS_CLIENT_ID + PROBE_API_CF_ACCESS_CLIENT_SECRET (>= 16 chars) or PROBE_API_ORIGIN_SHARED_SECRET (>= 16 chars).",
      );
    }
  }
  if (!hasRestrictedSources) return;

  if (policy.accessMode === "open") {
    throw new Error(
      "SECURITY BLOCKED: Cannot run restricted/private_only retrieval bundle with accessMode='open'. Use 'local-loopback', 'bearer-token', or 'cloudflare-access'.",
    );
  }
  if (policy.accessMode === "local-loopback" && !isLoopbackHost(host)) {
    throw new Error(
      `SECURITY BLOCKED: Cannot bind restricted/private_only bundle to non-loopback host '${host}' under accessMode='local-loopback'. Bind 127.0.0.1 or use bearer-token/cloudflare-access auth.`,
    );
  }
}

export function authorizeApiRequest(
  request: Request,
  options: {
    pathname: string;
    hasRestrictedSources: boolean;
    policy: SecurityPolicy;
    remoteAddress?: string;
  },
): { ok: true } | { ok: false; status: number; code: string; message: string } {
  // Always keep /health non-leaky liveness check available unless bearer auth is enforced for non-health
  if (options.pathname === "/health") {
    return { ok: true };
  }

  const { policy, hasRestrictedSources } = options;

  if (policy.accessMode === "bearer-token") {
    const authHeader = request.headers.get("authorization") ?? "";
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match || !policy.bearerToken || !constantTimeEqual(match[1]!.trim(), policy.bearerToken)) {
      return {
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        message: "Valid Bearer authentication token is required for this endpoint.",
      };
    }
    return { ok: true };
  }

  if (policy.accessMode === "cloudflare-access") {
    const serviceId = request.headers.get("cf-access-client-id");
    const serviceSecret = request.headers.get("cf-access-client-secret");
    const jwt = request.headers.get("cf-access-jwt-assertion");
    const originSecret = request.headers.get("x-probe-origin-secret");

    const validServiceToken = Boolean(
      serviceId &&
        serviceSecret &&
        policy.cfAccessClientId &&
        policy.cfAccessClientSecret &&
        constantTimeEqual(serviceId, policy.cfAccessClientId) &&
        constantTimeEqual(serviceSecret, policy.cfAccessClientSecret),
    );
    const validOriginJwt = Boolean(
      jwt &&
        isStructurallyValidUnexpiredJwt(jwt) &&
        originSecret &&
        policy.originSharedSecret &&
        constantTimeEqual(originSecret, policy.originSharedSecret),
    );

    if (!validServiceToken && !validOriginJwt) {
      return {
        ok: false,
        status: 403,
        code: "ACCESS_DENIED",
        message: "Verified Cloudflare Access service token or authenticated origin secret is required.",
      };
    }
    return { ok: true };
  }

  if (policy.accessMode === "local-loopback" && hasRestrictedSources) {
    const urlHost = (() => {
      try {
        return new URL(request.url).hostname;
      } catch {
        return "";
      }
    })();
    const forwarded = request.headers.get("x-forwarded-for");
    if (forwarded && !isLoopbackHost(forwarded.split(",")[0] ?? "")) {
      return {
        ok: false,
        status: 403,
        code: "LOOPBACK_ONLY",
        message: "Forwarded non-loopback access to restricted sources is forbidden.",
      };
    }
    if (options.remoteAddress && !isLoopbackHost(options.remoteAddress)) {
      return {
        ok: false,
        status: 403,
        code: "LOOPBACK_ONLY",
        message: "Remote access to restricted bundle is blocked in local-loopback mode.",
      };
    }
    if (urlHost && !isLoopbackHost(urlHost)) {
      return {
        ok: false,
        status: 403,
        code: "LOOPBACK_ONLY",
        message: "Host header must resolve to loopback in local-loopback mode.",
      };
    }
    return { ok: true };
  }

  if (hasRestrictedSources && policy.accessMode === "open") {
    return {
      ok: false,
      status: 403,
      code: "RESTRICTED_PROFILE",
      message: "Restricted documentary sources cannot be served under open access policy.",
    };
  }

  return { ok: true };
}

export function resolveCorsHeaders(
  request: Request,
  policy: SecurityPolicy,
  hasRestrictedSources: boolean,
): Record<string, string> {
  const origin = request.headers.get("origin");
  const out: Record<string, string> = {
    Vary: hasRestrictedSources
      ? "Origin, Authorization, CF-Access-Client-Id, CF-Access-Client-Secret, X-Probe-Origin-Secret"
      : "Origin",
  };
  if (!origin) return out;

  const allowed = policy.corsAllowedOrigins;
  if (!hasRestrictedSources && allowed.includes("*")) {
    out["Access-Control-Allow-Origin"] = "*";
    out["Access-Control-Allow-Methods"] = "GET, HEAD, POST, OPTIONS";
    out["Access-Control-Allow-Headers"] = "Content-Type, Authorization";
    out["Access-Control-Max-Age"] = "600";
    return out;
  }

  if (allowed.includes(origin)) {
    out["Access-Control-Allow-Origin"] = origin;
    out["Access-Control-Allow-Methods"] = "GET, HEAD, POST, OPTIONS";
    out["Access-Control-Allow-Headers"] =
      "Content-Type, Authorization, CF-Access-Client-Id, CF-Access-Client-Secret";
    out["Access-Control-Max-Age"] = "600";
    return out;
  }

  return out;
}

export function detectUnsafeUrlOrInput(rawUrl: string): string | null {
  if (rawUrl.includes("\0") || /%00/i.test(rawUrl)) {
    return "Null byte detected in request URL.";
  }
  if (rawUrl.includes("\\") || /%5c/i.test(rawUrl)) {
    return "Backslash path traversal sequence is rejected.";
  }
  if (/(^|\/)\.\.(\/|$)|%2e%2e/i.test(rawUrl)) {
    return "Parent directory traversal ('..') is rejected.";
  }
  return null;
}

export function containsPrototypePollutionKey(obj: unknown, depth = 0): boolean {
  if (depth > 8 || obj === null || typeof obj !== "object") return false;
  if (Array.isArray(obj)) {
    return obj.some((item) => containsPrototypePollutionKey(item, depth + 1));
  }
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      return true;
    }
    if (containsPrototypePollutionKey((obj as Record<string, unknown>)[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

export function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
