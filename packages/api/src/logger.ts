export interface LogRecord {
  ts: string;
  level: "info" | "warn" | "error";
  event: string;
  requestId?: string;
  releaseId?: string;
  method?: string;
  path?: string;
  status?: number;
  durationMs?: number;
  cpuMs?: number;
  returnedCount?: number;
  remoteIp?: string;
  message?: string;
}

const SECRET_RE =
  /(Authorization\s*:\s*Bearer\s+|Bearer\s+|CF-Access-Client-Secret\s*:\s*|X-Probe-Origin-Secret\s*:\s*|password=|secret=|api_key=|token=)[^\s"',;]+/gi;

export function redactLogText(input: string): string {
  return input
    .replace(SECRET_RE, "$1[REDACTED]")
    .replace(
      /(CLOUDFLARE_API_TOKEN|R2_SECRET_ACCESS_KEY|PROBE_API_BEARER_TOKEN|CF_ACCESS_CLIENT_SECRET|PROBE_API_CF_ACCESS_CLIENT_SECRET|PROBE_API_ORIGIN_SHARED_SECRET)=[^\s"']+/g,
      "$1=[REDACTED]",
    );
}

export function sanitizeHeadersForLog(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  const blocked = new Set([
    "authorization",
    "cf-access-client-secret",
    "x-probe-origin-secret",
    "cookie",
    "set-cookie",
    "x-api-key",
  ]);
  for (const [key, val] of headers.entries()) {
    const low = key.toLowerCase();
    out[key] = blocked.has(low) ? "[REDACTED]" : redactLogText(val);
  }
  return out;
}

export function emitStructuredLog(
  record: LogRecord,
  sink: (line: string) => void = (line) => console.log(line),
): void {
  const safe: LogRecord = {
    ...record,
    ...(record.path ? { path: redactLogText(record.path) } : {}),
    ...(record.message ? { message: redactLogText(record.message) } : {}),
  };
  sink(JSON.stringify(safe));
}
