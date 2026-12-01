export type MediaVersioningMode = "none" | "content-hash";

const COMPOUND_IMAGE_EXT_REGEX = /^(.+?)(\.(?:master\.png|web\.webp))$/i;
const SIMPLE_EXT_REGEX = /^(.+?)(\.[a-z0-9]{2,8})$/i;
const ALREADY_HASHED_REGEX = /\.[a-f0-9]{12}(?:\.(?:master\.png|web\.webp)|\.[a-z0-9]{2,8})$/i;

export function normalizeMediaRelativePath(assetPath: string): string {
  const clean = assetPath.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
  const withoutMediaPrefix = clean.startsWith("media/") ? clean.slice("media/".length) : clean;
  if (
    !/^(corpus|knowledge)\//.test(withoutMediaPrefix) ||
    withoutMediaPrefix.split("/").includes("..")
  ) {
    throw new Error(`Invalid media asset path: ${assetPath}`);
  }
  return withoutMediaPrefix;
}

export function formatVersionedMediaPath(
  assetPath: string,
  sha256?: string,
  mode: MediaVersioningMode = "none",
): string {
  const clean = normalizeMediaRelativePath(assetPath);
  if (mode !== "content-hash" || !sha256 || !/^[a-f0-9]{12,}$/i.test(sha256)) {
    return `/media/${clean}`;
  }
  if (ALREADY_HASHED_REGEX.test(clean)) {
    return `/media/${clean}`;
  }
  const shortHash = sha256.slice(0, 12).toLowerCase();
  const compoundMatch = clean.match(COMPOUND_IMAGE_EXT_REGEX);
  if (compoundMatch) {
    return `/media/${compoundMatch[1]}.${shortHash}${compoundMatch[2]}`;
  }
  const simpleMatch = clean.match(SIMPLE_EXT_REGEX);
  if (simpleMatch) {
    return `/media/${simpleMatch[1]}.${shortHash}${simpleMatch[2]}`;
  }
  return `/media/${clean}.${shortHash}`;
}

export function resolvePublicMediaUrl(relMediaUrl: string, mediaBaseUrl = ""): string {
  const normalizedRel = relMediaUrl.startsWith("/") ? relMediaUrl : `/${relMediaUrl}`;
  const trimmedBase = mediaBaseUrl.replace(/\/+$/, "");
  return trimmedBase ? `${trimmedBase}${normalizedRel}` : normalizedRel;
}

export function derivePairedAssetRelativePaths(assetPath: string): {
  webRelPath: string;
  masterRelPath: string;
} {
  const clean = normalizeMediaRelativePath(assetPath);
  if (/\/pages\/(p\d+)\.master\.png$/i.test(clean)) {
    return {
      masterRelPath: clean,
      webRelPath: clean.replace(/\/pages\/(p\d+)\.master\.png$/i, "/pages/web/$1.web.webp"),
    };
  }
  if (/\/pages\/web\/(p\d+)\.web\.webp$/i.test(clean)) {
    return {
      webRelPath: clean,
      masterRelPath: clean.replace(/\/pages\/web\/(p\d+)\.web\.webp$/i, "/pages/$1.master.png"),
    };
  }
  if (/\.master\.png$/i.test(clean)) {
    return {
      masterRelPath: clean,
      webRelPath: clean.replace(/\.master\.png$/i, ".web.webp"),
    };
  }
  if (/\.web\.webp$/i.test(clean)) {
    return {
      webRelPath: clean,
      masterRelPath: clean.replace(/\.web\.webp$/i, ".master.png"),
    };
  }
  return {
    webRelPath: clean,
    masterRelPath: clean,
  };
}
