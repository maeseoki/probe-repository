import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";
import {
  evaluateCloudflareHeaders,
  parseCloudflareHeadersFile,
  resolveReleaseDir,
} from "./config.js";

const MIME_BY_EXT: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jsonl": "application/x-ndjson; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};

function resolveMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

function safeSubpath(rootDir: string, reqPath: string): string | null {
  const decoded = decodeURIComponent(reqPath.split("?")[0] ?? "/");
  const normalized = path.posix.normalize(decoded);
  if (normalized.includes("..")) return null;
  const rel = normalized.replace(/^\/+/, "");
  const candidate = path.resolve(rootDir, rel);
  const absRoot = path.resolve(rootDir);
  if (candidate !== absRoot && !candidate.startsWith(`${absRoot}${path.sep}`)) {
    return null;
  }
  return candidate;
}

async function resolveStaticAssetFile(
  webDir: string,
  pathname: string,
): Promise<{ filePath: string; statusCode: number; servedPath: string }> {
  const cleanPath = pathname.split("?")[0] ?? "/";
  const baseCandidate = safeSubpath(webDir, cleanPath);
  if (baseCandidate) {
    try {
      const st = await fsp.stat(baseCandidate);
      if (st.isFile()) {
        return { filePath: baseCandidate, statusCode: 200, servedPath: cleanPath };
      }
      if (st.isDirectory()) {
        const idxPath = path.join(baseCandidate, "index.html");
        if (fs.existsSync(idxPath)) {
          return {
            filePath: idxPath,
            statusCode: 200,
            servedPath: cleanPath.endsWith("/") ? `${cleanPath}index.html` : `${cleanPath}/index.html`,
          };
        }
      }
    } catch {
      // fall through to auto-trailing-slash / 404.html
    }

    const htmlCandidate = `${baseCandidate}.html`;
    if (fs.existsSync(htmlCandidate) && fs.statSync(htmlCandidate).isFile()) {
      return { filePath: htmlCandidate, statusCode: 200, servedPath: `${cleanPath}.html` };
    }
    const dirIndexCandidate = path.join(baseCandidate, "index.html");
    if (fs.existsSync(dirIndexCandidate) && fs.statSync(dirIndexCandidate).isFile()) {
      return { filePath: dirIndexCandidate, statusCode: 200, servedPath: `${cleanPath}/index.html` };
    }
  }

  const notFoundPage = path.join(webDir, "404.html");
  if (fs.existsSync(notFoundPage)) {
    return { filePath: notFoundPage, statusCode: 404, servedPath: "/404.html" };
  }
  return { filePath: "", statusCode: 404, servedPath: cleanPath };
}

export interface TwoOriginPreviewHandle {
  releaseId: string;
  webDir: string;
  mediaRoot: string;
  webOrigin: string;
  mediaOrigin: string;
  webPort: number;
  mediaPort: number;
  close: () => Promise<void>;
}

export async function startTwoOriginPreviewServers(options: {
  repoRoot?: string;
  releaseId?: string;
  mediaRoot?: string;
  host?: string;
  webPort?: number;
  mediaPort?: number;
} = {}): Promise<TwoOriginPreviewHandle> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const { releaseId, releaseDir } = await resolveReleaseDir(repoRoot, options.releaseId);
  const webDir = path.join(releaseDir, "web");
  const mediaRoot = options.mediaRoot
    ? path.resolve(options.mediaRoot)
    : path.join(releaseDir, "media-stage");
  const host = options.host ?? "127.0.0.1";
  const webPortWanted = options.webPort ?? 4321;
  const mediaPortWanted = options.mediaPort ?? 4322;

  const headersFile = path.join(webDir, "_headers");
  const headerRules = fs.existsSync(headersFile)
    ? parseCloudflareHeadersFile(await fsp.readFile(headersFile, "utf8"))
    : [];

  let actualWebOrigin = `http://${host}:${webPortWanted}`;

  const webServer = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url ?? "/", actualWebOrigin);
      const resolved = await resolveStaticAssetFile(webDir, reqUrl.pathname);

      if (!resolved.filePath) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not Found");
        return;
      }

      const hdrs = evaluateCloudflareHeaders(
        headerRules,
        reqUrl.pathname,
        resolveMimeType(resolved.filePath),
      );

      // Recompute CSP connect-src/img-src dynamically ONLY if ephemeral port differs from built manifest? No: leave built _headers intact!
      const buf = await fsp.readFile(resolved.filePath);
      hdrs["Content-Length"] = String(buf.length);
      res.writeHead(resolved.statusCode, hdrs);
      if (req.method === "HEAD") {
        res.end();
      } else {
        res.end(buf);
      }
    } catch (err) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(err instanceof Error ? err.message : "Internal preview error");
    }
  });

  const mediaServer = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      const corsHeaders: Record<string, string> = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
        "X-Content-Type-Options": "nosniff",
      };
      if (req.method === "OPTIONS") {
        res.writeHead(204, corsHeaders);
        res.end();
        return;
      }
      const candidate = safeSubpath(mediaRoot, reqUrl.pathname);
      if (!candidate || !fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
        res.writeHead(404, {
          ...corsHeaders,
          "Content-Type": "application/json; charset=utf-8",
        });
        res.end(JSON.stringify({ error: "Media object not found", path: reqUrl.pathname }));
        return;
      }
      const buf = await fsp.readFile(candidate);
      res.writeHead(200, {
        ...corsHeaders,
        "Content-Type": resolveMimeType(candidate),
        "Content-Length": String(buf.length),
        "Cache-Control": "public, max-age=31536000, immutable",
      });
      if (req.method === "HEAD") {
        res.end();
      } else {
        res.end(buf);
      }
    } catch (err) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(err instanceof Error ? err.message : "Media preview error");
    }
  });

  try {
    await Promise.all([
      new Promise<void>((resolve, reject) => {
        webServer.once("error", reject);
        webServer.listen(webPortWanted, host, () => resolve());
      }),
      new Promise<void>((resolve, reject) => {
        mediaServer.once("error", reject);
        mediaServer.listen(mediaPortWanted, host, () => resolve());
      }),
    ]);
  } catch (err) {
    webServer.close();
    mediaServer.close();
    throw err;
  }

  const webPort = (webServer.address() as AddressInfo).port;
  const mediaPort = (mediaServer.address() as AddressInfo).port;
  actualWebOrigin = `http://${host}:${webPort}`;
  const mediaOrigin = `http://${host}:${mediaPort}`;

  return {
    releaseId,
    webDir,
    mediaRoot,
    webOrigin: actualWebOrigin,
    mediaOrigin,
    webPort,
    mediaPort,
    close: async () => {
      await Promise.all([
        new Promise<void>((resolve) => webServer.close(() => resolve())),
        new Promise<void>((resolve) => mediaServer.close(() => resolve())),
      ]);
    },
  };
}
