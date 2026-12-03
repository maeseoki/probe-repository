import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SCHEMA_VERSION } from "../../core/src/index.js";
import {
  ProbeRetrievalService,
  buildPrecomputedIndex,
  type RetrievalBundle,
} from "../../retrieval/src/index.js";
import {
  assertApiAccessPolicySafe,
  createApiApp,
  redactLogText,
  startNodeApiServer,
} from "../src/index.js";

function buildRestrictedBundle(): RetrievalBundle {
  return {
    manifest: {
      schemaVersion: SCHEMA_VERSION,
      bundleFormatVersion: "1.0.0",
      releaseId: "20261203t120000z-complete-sec0001",
      createdAt: "2026-12-03T12:00:00Z",
      profile: "complete",
      editionKind: "complete_edition",
      environment: "production-access",
      indexingPolicy: "noindex",
      accessRecommendation: "authenticated_or_authorized",
      hasRestrictedSources: true,
      allowedPublicationStatuses: ["public", "private_only"],
      urls: {
        siteUrl: "https://probearchive.org",
        mediaBaseUrl: "https://media.probearchive.org",
      },
      gitCommitSha: "sec0001",
      contractVersions: {
        coreSchemaVersion: SCHEMA_VERSION,
        schemaCount: 18,
        schemasSha256: "a".repeat(64),
      },
      webArtifactsHash: "b".repeat(64),
      mediaArtifactsHash: "c".repeat(64),
      bundleSha256: "e".repeat(64),
      bundleSizeBytes: 1024,
      sourceIds: [],
      counts: {
        sources: 0,
        documents: 0,
        sections: 0,
        chunks: 0,
        technicalRecords: 0,
        pages: 0,
        figures: 0,
        tables: 0,
        overrides: 0,
        indexedTerms: 0,
        postings: 0,
      },
    },
    sources: [],
    documents: [],
    sections: [],
    chunks: [],
    technicalRecords: [],
    pages: [],
    figures: [],
    tables: [],
    indices: {
      hybrid: buildPrecomputedIndex([]),
      chunks: buildPrecomputedIndex([]),
      sections: buildPrecomputedIndex([]),
    },
  };
}

describe("@probe/api security controls, validation & private_only guards", () => {
  it("blocks restricted bundles on open access or non-loopback local mode at startup", () => {
    expect(() =>
      assertApiAccessPolicySafe({
        hasRestrictedSources: true,
        host: "127.0.0.1",
        policy: { accessMode: "open", corsAllowedOrigins: [] },
      }),
    ).toThrow(/SECURITY BLOCKED/);

    expect(() =>
      assertApiAccessPolicySafe({
        hasRestrictedSources: true,
        host: "0.0.0.0",
        policy: { accessMode: "local-loopback", corsAllowedOrigins: [] },
      }),
    ).toThrow(/SECURITY BLOCKED/);

    expect(() =>
      assertApiAccessPolicySafe({
        hasRestrictedSources: true,
        host: "0.0.0.0",
        policy: {
          accessMode: "cloudflare-access",
          cfAccessClientId: "trusted-service-id",
          corsAllowedOrigins: [],
        },
      }),
    ).toThrow(/SECURITY ERROR/);

    expect(() =>
      assertApiAccessPolicySafe({
        hasRestrictedSources: true,
        host: "0.0.0.0",
        policy: {
          accessMode: "cloudflare-access",
          cfAccessClientId: "trusted-service-id",
          cfAccessClientSecret: "trusted-service-secret-0123456789",
          corsAllowedOrigins: ["https://probearchive.org"],
        },
      }),
    ).not.toThrow();

    expect(() =>
      assertApiAccessPolicySafe({
        hasRestrictedSources: true,
        host: "0.0.0.0",
        policy: {
          accessMode: "bearer-token",
          bearerToken: "0123456789abcdef0123456789abcdef",
          corsAllowedOrigins: ["https://probearchive.org"],
        },
      }),
    ).not.toThrow();
  });

  it("enforces read-only HTTP methods, strict validation, traversal blocking, and 413/415/429 limits", async () => {
    const logs: string[] = [];
    const app = createApiApp({
      service: new ProbeRetrievalService(buildRestrictedBundle()),
      securityPolicy: {
        accessMode: "bearer-token",
        bearerToken: "super-secret-bearer-token-987654321",
        corsAllowedOrigins: ["https://probearchive.org"],
      },
      rateLimit: { maxRequests: 6, windowMs: 60_000 },
      logSink: (l) => logs.push(l),
    });

    const authHeaders = { Authorization: "Bearer super-secret-bearer-token-987654321" };

    // Unauthenticated /health under restricted bearer policy returns minimal non-leaky liveness (NB11)
    const anonHealthRes = await app.handleRequest(new Request("http://127.0.0.1/health"));
    expect(anonHealthRes.status).toBe(200);
    const anonHealth = (await anonHealthRes.json()) as Record<string, unknown>;
    expect(anonHealth).toEqual({
      status: "ok",
      releaseId: "20261203t120000z-complete-sec0001",
    });

    // Authenticated /health includes operational telemetry
    const authHealthRes = await app.handleRequest(
      new Request("http://127.0.0.1/health", { headers: authHeaders }),
    );
    expect(authHealthRes.status).toBe(200);
    const authHealth = (await authHealthRes.json()) as Record<string, unknown>;
    expect(authHealth.bundleSha256).toBeTruthy();

    expect((await app.handleRequest(new Request("http://127.0.0.1/v1/manifest"))).status).toBe(401);

    // Disallow mutating methods (PUT, DELETE, PATCH, and POST outside /v1/search)
    for (const method of ["PUT", "DELETE", "PATCH"]) {
      const res = await app.handleRequest(
        new Request("http://127.0.0.1/v1/search?q=test", { method, headers: authHeaders }),
      );
      expect(res.status).toBe(405);
      expect(res.headers.get("allow")).toContain("GET");
    }

    // Traversal & null-byte attempts blocked early in handleRequest
    for (const badPath of [
      "/v1/sources/%2e%2e%2fetc%2fpasswd",
      "/v1/chunks/chk%3Afoo%00bar",
      "/v1/pages/ford-training-es%5c..%5cp0001",
    ]) {
      const res = await app.handleRequest(
        new Request(`http://127.0.0.1${badPath}`, { headers: authHeaders }),
      );
      expect(res.status, badPath).toBe(400);
    }

    // Even when standard Request constructor normalizes literal `..` away, route never leaks anything
    const normalizedTraversal = await app.handleRequest(
      new Request("http://127.0.0.1/v1/sources/../../etc/passwd", { headers: authHeaders }),
    );
    expect([400, 404]).toContain(normalizedTraversal.status);

    // Rate limiting (maxRequests=6) triggers 429 on request #7 even if attacker spoofs rotating CF-Connecting-IP (NB2)
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) {
      const r = await app.handleRequest(
        new Request("http://127.0.0.1/v1/manifest", {
          headers: { ...authHeaders, "CF-Connecting-IP": `203.0.113.${i + 1}` },
        }),
        { remoteAddress: "198.51.100.10" },
      );
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 6).every((s) => s === 200)).toBe(true);
    expect(statuses[6]).toBe(429);

    // Logs must never contain the bearer secret
    const joinedLogs = logs.join("\n");
    expect(joinedLogs).not.toContain("super-secret-bearer-token-987654321");
    expect(redactLogText("Authorization: Bearer topsecret123")).toBe(
      "Authorization: Bearer [REDACTED]",
    );
    expect(redactLogText("X-Probe-Origin-Secret: originsecret123")).toBe(
      "X-Probe-Origin-Secret: [REDACTED]",
    );
  });

  it("rejects unknown params, oversized POST bodies (413), wrong Content-Type (415), spoofed CF headers, and prototype keys", async () => {
    const app = createApiApp({
      service: new ProbeRetrievalService(buildRestrictedBundle()),
      securityPolicy: {
        accessMode: "cloudflare-access",
        cfAccessClientId: "trusted-service-id",
        cfAccessClientSecret: "trusted-service-secret-0123456789",
        originSharedSecret: "trusted-origin-secret-0123456789",
        corsAllowedOrigins: ["https://probearchive.org"],
      },
      rateLimit: { maxRequests: 100, windowMs: 60_000 },
      logSink: () => {},
    });

    const jwtHeader = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
    const validJwtPayload = Buffer.from(
      JSON.stringify({ sub: "auditor", exp: Math.floor(Date.now() / 1000) + 3600 }),
    ).toString("base64url");
    const expiredJwtPayload = Buffer.from(
      JSON.stringify({ sub: "auditor", exp: Math.floor(Date.now() / 1000) - 60 }),
    ).toString("base64url");
    const validJwt = `${jwtHeader}.${validJwtPayload}.fakesig`;
    const expiredJwt = `${jwtHeader}.${expiredJwtPayload}.fakesig`;

    // Forged JWT assertion, expired JWT, or Client-Id without matching secret MUST be rejected (403)
    const forgedJwt = await app.handleRequest(
      new Request("http://127.0.0.1/v1/manifest", {
        headers: { "CF-Access-Jwt-Assertion": "fake.jwt.token" },
      }),
    );
    expect(forgedJwt.status).toBe(403);

    const expiredOriginJwt = await app.handleRequest(
      new Request("http://127.0.0.1/v1/manifest", {
        headers: {
          "CF-Access-Jwt-Assertion": expiredJwt,
          "X-Probe-Origin-Secret": "trusted-origin-secret-0123456789",
        },
      }),
    );
    expect(expiredOriginJwt.status).toBe(403);

    const wrongOriginSecret = await app.handleRequest(
      new Request("http://127.0.0.1/v1/manifest", {
        headers: {
          "CF-Access-Jwt-Assertion": validJwt,
          "X-Probe-Origin-Secret": "wrong-origin-secret",
        },
      }),
    );
    expect(wrongOriginSecret.status).toBe(403);

    const validOriginJwt = await app.handleRequest(
      new Request("http://127.0.0.1/v1/manifest", {
        headers: {
          "CF-Access-Jwt-Assertion": validJwt,
          "X-Probe-Origin-Secret": "trusted-origin-secret-0123456789",
        },
      }),
    );
    expect(validOriginJwt.status).toBe(200);

    const missingSecret = await app.handleRequest(
      new Request("http://127.0.0.1/v1/manifest", {
        headers: { "CF-Access-Client-Id": "trusted-service-id" },
      }),
    );
    expect(missingSecret.status).toBe(403);

    const cfHeaders = {
      "CF-Access-Client-Id": "trusted-service-id",
      "CF-Access-Client-Secret": "trusted-service-secret-0123456789",
    };

    // Unknown filter parameter -> 400
    const badParam = await app.handleRequest(
      new Request("http://127.0.0.1/v1/search?q=torque&unknownHack=1", { headers: cfHeaders }),
    );
    expect(badParam.status).toBe(400);

    // Query > 500 chars -> 400
    const longQ = await app.handleRequest(
      new Request(`http://127.0.0.1/v1/search?q=${"a".repeat(505)}`, { headers: cfHeaders }),
    );
    expect(longQ.status).toBe(400);

    // Wrong Content-Type -> 415
    const wrongCt = await app.handleRequest(
      new Request("http://127.0.0.1/v1/search", {
        method: "POST",
        headers: { ...cfHeaders, "Content-Type": "text/plain" },
        body: "q=test",
      }),
    );
    expect(wrongCt.status).toBe(415);

    // Body > 16 KiB -> 413
    const hugePost = await app.handleRequest(
      new Request("http://127.0.0.1/v1/search", {
        method: "POST",
        headers: { ...cfHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ q: "a".repeat(17_000) }),
      }),
    );
    expect(hugePost.status).toBe(413);

    // Prototype pollution key -> 400
    const protoPost = await app.handleRequest(
      new Request("http://127.0.0.1/v1/search", {
        method: "POST",
        headers: { ...cfHeaders, "Content-Type": "application/json" },
        body: '{"q":"torque","__proto__":{"polluted":true}}',
      }),
    );
    expect(protoPost.status).toBe(400);

    // Restricted bundle emits private Cache-Control and configured CORS only
    const manifestRes = await app.handleRequest(
      new Request("http://127.0.0.1/v1/manifest", {
        headers: { ...cfHeaders, Origin: "https://probearchive.org" },
      }),
    );
    expect(manifestRes.status).toBe(200);
    expect(manifestRes.headers.get("cache-control")).toContain("private");
    expect(manifestRes.headers.get("access-control-allow-origin")).toBe("https://probearchive.org");

    const blockedCors = await app.handleRequest(
      new Request("http://127.0.0.1/v1/manifest", {
        headers: { ...cfHeaders, Origin: "https://evil.example" },
      }),
    );
    expect(blockedCors.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("blocks raw literal dot-dot path traversal over node:http before Request normalization", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "probe-api-sec-http-"));
    const bundlePath = path.join(tmp, "retrieval-bundle.json");
    const restricted = buildRestrictedBundle();
    await fs.writeFile(bundlePath, JSON.stringify(restricted), "utf8");

    const srv = await startNodeApiServer({
      bundlePath,
      host: "127.0.0.1",
      port: 0,
      accessMode: "bearer-token",
      bearerToken: "raw-socket-test-token-1234567890",
      quietLogs: true,
    });

    try {
      const rawResponse = await new Promise<string>((resolve, reject) => {
        const sock = net.createConnection({ host: "127.0.0.1", port: srv.port }, () => {
          sock.write(
            "GET /v1/sources/../../etc/passwd HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n",
          );
        });
        const chunks: Buffer[] = [];
        sock.on("data", (c) => chunks.push(c));
        sock.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
        sock.on("error", reject);
      });
      expect(rawResponse).toContain("HTTP/1.1 400");
      expect(rawResponse).toContain("UNSAFE_INPUT");

      // NB12 regression: chunked POST > 16 KiB without Content-Length returns clean 413 PAYLOAD_TOO_LARGE
      const hugeJson = JSON.stringify({ q: "a".repeat(17_000) });
      const chunkedFrame = `${hugeJson.length.toString(16)}\r\n${hugeJson}\r\n0\r\n\r\n`;
      const chunkedResponse = await new Promise<string>((resolve, reject) => {
        const sock = net.createConnection({ host: "127.0.0.1", port: srv.port }, () => {
          sock.write(
            "POST /v1/search HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer raw-socket-test-token-1234567890\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n" +
              chunkedFrame,
          );
        });
        const chunks: Buffer[] = [];
        sock.on("data", (c) => chunks.push(c));
        sock.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
        sock.on("error", reject);
      });
      expect(chunkedResponse).toContain("HTTP/1.1 413");
      expect(chunkedResponse).toContain("PAYLOAD_TOO_LARGE");
    } finally {
      await srv.close();
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
