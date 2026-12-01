import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import YAML from "../site/node_modules/yaml/dist/index.js";
import {
  DIAGNOSTIC_SHORTCUTS,
  NAV_AREAS,
  PRIORITY_SEARCH_QUERIES,
  SITE_BRAND,
  VEHICLE_SYSTEMS,
} from "../site/src/config/site-config.js";
import { UI_STRINGS } from "../site/src/config/ui-strings.js";
import {
  classifyWorkshopGroup,
  escapeMdxAttributeText,
  formatApplicabilityLine,
  formatBytes,
  formatPrintedRange,
  formatYearsRange,
  isApplicabilityPartialOrUnknown,
  padPage,
} from "../site/src/lib/formatters.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const siteDist = path.join(repoRoot, "site/dist");
const hasSiteDist = fs.existsSync(path.join(siteDist, "index.html"));
const hasPrivateManualsInDist =
  hasSiteDist &&
  fs.existsSync(path.join(siteDist, "manuals/index.html")) &&
  fs.existsSync(path.join(siteDist, "manuals/ford-training-es/index.html"));

describe("Phase 4 site configuration & formatters", () => {
  it("defines the Probe Archive identity, 8 nav areas, 12 vehicle systems, and 6 priority queries", () => {
    expect(SITE_BRAND.name).toBe("Probe Archive");
    expect(SITE_BRAND.defaultLocale).toBe("es");
    expect(NAV_AREAS).toHaveLength(8);
    expect(VEHICLE_SYSTEMS).toHaveLength(12);
    expect(VEHICLE_SYSTEMS.map((s) => s.slug)).toEqual(
      expect.arrayContaining([
        "engine",
        "electrical",
        "diagnostics",
        "cooling",
        "ignition",
        "fuel",
        "brakes",
        "transmission",
        "suspension",
        "steering",
        "hvac",
        "body",
      ]),
    );
    expect(PRIORITY_SEARCH_QUERIES).toHaveLength(6);
    expect(DIAGNOSTIC_SHORTCUTS.length).toBeGreaterThanOrEqual(4);
  });

  it("keeps orthogonal extraction and verification semantics and never claims AI review is human verification", () => {
    const ext = UI_STRINGS.es.extraction;
    const ver = UI_STRINGS.es.verification;

    expect(ext.auto_extracted.label).not.toBe(ver.unverified.label);
    expect(ext.blank_or_divider.tone).toBe("muted");
    expect(ver.agent_reviewed.explanation).toMatch(/No equivale a certificación humana/i);
    expect(ver.multi_agent_cross_checked.explanation).toMatch(/No constituye certificación técnica humana/i);
    expect(ver.human_verified.label).toMatch(/persona|human/i);
  });

  it("formats applicability, bytes, years, printed pages, and workshop groups honestly", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1024)).toBe("1.0 KiB");
    expect(formatBytes(2.5 * 1024 * 1024)).toBe("2.5 MiB");
    expect(formatYearsRange("unknown")).toBe("Sin especificar (unknown)");
    expect(formatYearsRange({ from: 1993, to: 1997 })).toBe("1993–1997");
    expect(padPage(60)).toBe("0060");
    expect(escapeMdxAttributeText('a "b"')).toBe("a &quot;b&quot;");
    expect(formatPrintedRange("unknown")).toContain("sin verificar");
    expect(formatPrintedRange({ start: "03-03B-1", end: "03-03B-8", confidence: "high" })).toBe(
      "Impresa 03-03B-1–03-03B-8 (high)",
    );

    const partial = {
      make: "Ford" as const,
      model: "Probe" as const,
      generation: "unknown" as const,
      years: "unknown" as const,
      engines: ["unknown" as const],
      transmissions: ["unknown" as const],
      markets: ["unknown" as const],
    };
    expect(isApplicabilityPartialOrUnknown(partial)).toBe(true);
    expect(formatApplicabilityLine(partial)).toContain("Años: sin especificar");

    const grp = classifyWorkshopGroup("Grupo 03 Motor · Sección 03-03B", "sec-03-03b");
    expect(grp.groupKey).toBe("grupo-03");
    expect(grp.groupLabel).toContain("Grupo 03");
  });

  it("enforces local-only typography/assets in site styles and Starlight configuration", () => {
    const css = fs.readFileSync(path.join(repoRoot, "site/src/styles/custom.css"), "utf8");
    expect(css).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com|@import\s+url\(['"]?https?:/i);

    const astroCfg = fs.readFileSync(path.join(repoRoot, "site/astro.config.mjs"), "utf8");
    expect(astroCfg).toContain("defaultLocale: 'root'");
    expect(astroCfg).toContain("lang: 'es'");
    expect(astroCfg).toContain("pagefind: true");

    expect(fs.existsSync(path.join(repoRoot, "site/public/favicon.svg"))).toBe(true);

    const ciRaw = fs.readFileSync(path.join(repoRoot, ".github/workflows/ci.yml"), "utf8");
    const ciDoc = YAML.parse(ciRaw) as { jobs?: { verify?: { steps?: unknown[] } } };
    expect(ciDoc?.jobs?.verify?.steps?.length).toBeGreaterThanOrEqual(8);
  });
});

describe.runIf(hasSiteDist)("Phase 4 static build artifacts (site/dist)", () => {
  it("emits core portal, search, technical-index, LLM, and methodology routes", () => {
    const requiredRoutes = [
      "index.html",
      "favicon.svg",
      "search/index.html",
      "diagnostics-hub/index.html",
      "llms/index.html",
      "llms.txt",
      "about/index.html",
      "about/methodology/index.html",
      "technical-index/index.html",
      "technical-index/obd1_dtc/index.html",
      "technical-index/cooling_system/index.html",
      "technical-index/ecu_terminal/index.html",
      "technical-index/relay_fuse/index.html",
      "technical-index/tightening_torque/index.html",
      "technical-index/fluid_capacity/index.html",
      "technical-index/diagnostic_connector/index.html",
      "technical-index/sensor_actuator/index.html",
      "technical-index/mechanical_tolerance/index.html",
      "technical-index/component_ref/index.html",
    ];
    for (const rel of requiredRoutes) {
      expect(fs.existsSync(path.join(siteDist, rel)), `Missing route: ${rel}`).toBe(true);
    }
  });

  it("contains zero remote font/CDN imports and zero leaked local /home/ paths", () => {
    const htmlSample = [
      "index.html",
      "search/index.html",
      "llms/index.html",
      "about/methodology/index.html",
      "technical-index/obd1_dtc/index.html",
    ];
    for (const rel of htmlSample) {
      const html = fs.readFileSync(path.join(siteDist, rel), "utf8");
      expect(html).not.toMatch(/https?:\/\/(fonts\.googleapis|fonts\.gstatic|cdn\.jsdelivr|unpkg\.com)/i);
      expect(html).not.toContain("/home/victor");
    }

    for (const jsonRel of ["index/documents.json", "index/site-stats.json", "index/search-catalog.json"]) {
      const raw = fs.readFileSync(path.join(siteDist, jsonRel), "utf8");
      expect(raw).not.toContain("/home/victor");
      expect(() => JSON.parse(raw)).not.toThrow();
    }
  });

  it("renders technical-index records directly in static HTML without requiring JavaScript", () => {
    const dtcHtml = fs.readFileSync(path.join(siteDist, "technical-index/obd1_dtc/index.html"), "utf8");
    expect(dtcHtml).toContain("Probe Archive");
    expect(dtcHtml).toMatch(/KOEO|KOER|DTC|P0/i);
    expect(dtcHtml).toContain("/index/technical/obd1_dtc.jsonl");

    const catalog = JSON.parse(fs.readFileSync(path.join(siteDist, "index/search-catalog.json"), "utf8")) as {
      count: number;
      items: Array<{ id: string; webUrl: string }>;
    };
    expect(catalog.count).toBeGreaterThanOrEqual(70);
    expect(catalog.items.length).toBe(catalog.count);
  });
});

describe.runIf(hasPrivateManualsInDist)("Phase 4 full corpus web build (PROBE_PROFILE=private)", () => {
  it("builds manual catalog, 3 manual detail sheets, and corpus DocumentWorkspace with Pagefind shards", () => {
    for (const rel of [
      "manuals/index.html",
      "manuals/ford-training-es/index.html",
      "manuals/ford-workshop-es/index.html",
      "manuals/haynes/index.html",
      "pagefind/pagefind.js",
      "pagefind/pagefind-entry.json",
    ]) {
      expect(fs.existsSync(path.join(siteDist, rel)), `Missing private artifact: ${rel}`).toBe(true);
    }

    const haynesDetail = fs.readFileSync(path.join(siteDist, "manuals/haynes/index.html"), "utf8");
    expect(haynesDetail).toContain("61042");
    expect(haynesDetail).toMatch(/Sin especificar|unknown/i);

    const fig60Rel =
      "manuals/ford-training-es/04-control-electronico-pcm-sensores-y-diagrama-completo-fig-60/04-gestion-electronica-pcm-y-fig60/index.html";
    const fig60Html = fs.readFileSync(path.join(siteDist, fig60Rel), "utf8");
    expect(fig60Html).toContain('id="page-p0060"');
    expect(fig60Html).toContain('id="probe-zoom-lightbox"');
    expect(fig60Html).toContain("/md/manuals/ford-training-es/");
    expect(fig60Html).toContain('data-pagefind-filter="fuente:ford-training-es"');

    const haynesCh06Rel =
      "manuals/haynes/chapter-6-emissions-and-engine-control-systems/ch06-chapter-6-emissions-and-engine-control-systems/index.html";
    const haynesCh06 = fs.readFileSync(path.join(siteDist, haynesCh06Rel), "utf8");
    expect(haynesCh06).toContain('lang="en"');
  });

  it("keeps search-catalog.json compact and accurately classifies systems, tables, and figures", () => {
    const stat = fs.statSync(path.join(siteDist, "index/search-catalog.json"));
    expect(stat.size).toBeLessThan(1024 * 1024);
    const catalog = JSON.parse(fs.readFileSync(path.join(siteDist, "index/search-catalog.json"), "utf8")) as {
      count: number;
      items: Array<{ id: string; domain?: string; hasTables?: boolean; hasFigures?: boolean }>;
    };
    expect(catalog.count).toBeGreaterThanOrEqual(200);
    expect(catalog.items.length).toBe(catalog.count);

    const byId = new Map(catalog.items.map((item) => [item.id, item]));
    expect(byId.get("sec:ford-workshop-es:sec-18-01")?.domain).toBe("electrical");
    expect(byId.get("sec:haynes:ch12b-wiring-diagrams")?.domain).toBe("electrical");
    expect(byId.get("sec:ford-training-es:04-gestion-electronica-pcm-y-fig60")?.domain).toBe("diagnostics");
    expect(byId.get("sec:ford-workshop-es:sec-03-03b")?.domain).toBe("cooling");
    expect(catalog.items.some((item) => item.hasTables)).toBe(true);
    expect(catalog.items.some((item) => item.hasFigures)).toBe(true);
  });
});
