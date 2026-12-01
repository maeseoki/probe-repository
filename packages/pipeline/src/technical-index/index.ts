import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import YAML from "yaml";
import {
  derivePairedAssetRelativePaths,
  SCHEMA_VERSION,
  TechnicalDomainSchema,
  TechnicalRecordSchema,
  type ExportProfileSpec,
  type TechnicalDomain,
  type TechnicalRecord,
} from "@probe/core";
import { DEFAULT_REPO_ROOT } from "../adapters/tool-resolver.js";

export const TECHNICAL_DOMAINS: readonly TechnicalDomain[] = TechnicalDomainSchema.options;

export const TECHNICAL_DOMAIN_LABELS: Record<
  TechnicalDomain,
  { title: string; description: string }
> = {
  obd1_dtc: {
    title: "Códigos DTC OBD-I y OBD-II",
    description:
      "Códigos de destellos de dos y tres dígitos (MECS / EEC-IV) y códigos P0xxx documentados, separando origen y aplicabilidad.",
  },
  diagnostic_connector: {
    title: "Conectores de diagnóstico (DLC / STAR)",
    description:
      "Interfaces DLC junto a batería, probador STAR, puente TEN–GND y STI–GND, terminales SML/VPWR/STO/STI y discrepancias entre mazos.",
  },
  sensor_actuator: {
    title: "Sensores y actuadores",
    description:
      "Asignación de pines, lecturas de resistencia/tensión y reglas EGR/TPS/ECT/CKP/CMP/VRIS/resistencias de soplador verificadas visualmente.",
  },
  ecu_terminal: {
    title: "Terminales PCM / ECU y caja de diagnóstico",
    description:
      "Correspondencia verificada entre conectores PCM (1A–3N), pines de caja de diagnósticos (1–60), colores de cable y advertencias de microtexto ilegible.",
  },
  relay_fuse: {
    title: "Fusibles, relés y cajas de distribución",
    description:
      "Panel interior 14A068, caja principal bajo capó 14A067, relés de refrigeración/arranque/soplador y discrepancias documentales (p. ej. F/P INJ 30 A vs 36 A).",
  },
  cooling_system: {
    title: "Sistema de refrigeración y electroventiladores",
    description:
      "Esquemas eléctricos 2.5L KL-DE (PA18480-D) vs 2.0L FS-DE (EQ4008-C), sensores ECT, variantes UK y especificaciones térmicas/refrigerante.",
  },
  tightening_torque: {
    title: "Pares de apriete y secuencias de montaje",
    description:
      "Pares verificados por variante y fuente (culata, bancada, biela, colectores, poleas, volante vs plato conductor y tuercas de rueda).",
  },
  fluid_capacity: {
    title: "Lubricantes, fluidos y capacidades",
    description:
      "Especificaciones Ford (ESA/ESE/ESR/ESW/MERCON), viscosidades de aceite, capacidades 2.5L KL-DE y presiones de neumáticos.",
  },
  mechanical_tolerance: {
    title: "Tolerancias mecánicas y holguras de motor",
    description:
      "Cotas estándar y límites de servicio 2.5L KL-DE (2C-3/2C-4) y 2.0L FS (2A/2C-1/2C-2), preservando erratas impresas literales.",
  },
  component_ref: {
    title: "Referencias de componentes, conectores y utillaje",
    description:
      "Códigos de conectores, filtros (FL 822), bujías (AGSP33C), utillaje especial Ford y avisos de incompatibilidad Probe vs Mazda 626.",
  },
};

export interface TechnicalIndexManifest {
  schemaVersion: string;
  generatedAt: string;
  profile: string;
  totalRecords: number;
  domains: Array<{
    domain: TechnicalDomain;
    title: string;
    recordCount: number;
    jsonlUrl: string;
  }>;
  countsByVerificationStatus: Record<string, number>;
  countsByVariantScope: Record<string, number>;
  discrepancyCount: number;
}

const TechnicalDomainFileSchema = YAML;

export async function loadTechnicalRecords(options: { repoRoot?: string } = {}): Promise<{
  records: TechnicalRecord[];
  byDomain: Map<TechnicalDomain, TechnicalRecord[]>;
}> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const dir = path.join(repoRoot, "knowledge", "_technical-index");
  if (!fs.existsSync(dir)) {
    return { records: [], byDomain: new Map() };
  }

  const records: TechnicalRecord[] = [];
  const byDomain = new Map<TechnicalDomain, TechnicalRecord[]>();
  const seenIds = new Set<string>();

  for (const domain of TECHNICAL_DOMAINS) {
    byDomain.set(domain, []);
    const filePath = path.join(dir, `${domain}.yaml`);
    if (!fs.existsSync(filePath)) continue;

    const raw = await fsp.readFile(filePath, "utf8");
    const parsed = TechnicalDomainFileSchema.parse(raw) as unknown;
    const rows = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && Array.isArray((parsed as { records?: unknown[] }).records)
        ? (parsed as { records: unknown[] }).records
        : null;

    if (!rows) {
      throw new Error(`Invalid YAML structure in ${filePath}: expected array or { records: [...] }`);
    }

    for (const row of rows) {
      const rec = TechnicalRecordSchema.parse(row);
      if (rec.domain !== domain) {
        throw new Error(
          `TechnicalRecord '${rec.recordId}' has domain '${rec.domain}' inside ${domain}.yaml`,
        );
      }
      if (seenIds.has(rec.recordId)) {
        throw new Error(`Duplicate TechnicalRecord id '${rec.recordId}'`);
      }
      seenIds.add(rec.recordId);
      records.push(rec);
      byDomain.get(domain)!.push(rec);
    }
  }

  return { records, byDomain };
}

export function filterTechnicalRecordsForProfile(
  records: TechnicalRecord[],
  profileSpec: ExportProfileSpec,
): TechnicalRecord[] {
  const allowed = new Set<string>(profileSpec.allowedPublicationStatuses);
  const stripPrivateCorpusAssets = !profileSpec.includeCorpusManuals;

  return records
    .filter((rec) => allowed.has(rec.publicationStatus))
    .map((rec) => {
      if (!stripPrivateCorpusAssets) return rec;
      return {
        ...rec,
        evidenceAssets: rec.evidenceAssets.filter(
          (asset) =>
            asset.publicationStatus === "public" &&
            !asset.relativePath.startsWith("corpus/") &&
            !asset.relativePath.startsWith("overrides/"),
        ),
      };
    });
}

export function enrichTechnicalRecordsForExport(options: {
  records: TechnicalRecord[];
  includeCorpusManuals: boolean;
  resolveMediaUrl: (relPath: string) => string | undefined;
  resolveSectionUrl: (sourceId: string, physicalPage: number, pageIds?: string[]) => string | undefined;
}): TechnicalRecord[] {
  const { records, includeCorpusManuals, resolveMediaUrl, resolveSectionUrl } = options;

  return records.map((rec) => {
    const recordWebUrl = `/technical-index/${rec.domain}/#${rec.recordId}`;
    const firstProv = rec.provenance[0];
    const provenanceSectionUrl = firstProv
      ? resolveSectionUrl(firstProv.sourceId, firstProv.physicalPages.start, firstProv.pageIds)
      : undefined;

    const enrichedAssets = rec.evidenceAssets.map((asset) => {
      const cleanRel = asset.relativePath.replace(/\\/g, "/").replace(/^\.\//, "");
      const sectionUrl = includeCorpusManuals
        ? (resolveSectionUrl(asset.sourceId, asset.physicalPage) ?? provenanceSectionUrl)
        : undefined;

      if (cleanRel.startsWith("overrides/")) {
        return {
          ...asset,
          webUrl: `/${cleanRel}`,
          ...(sectionUrl ? { sectionUrl } : {}),
        };
      }

      if (/^(corpus|knowledge)\//.test(cleanRel)) {
        const paired = derivePairedAssetRelativePaths(cleanRel);
        const masterUrl = resolveMediaUrl(paired.masterRelPath) ?? resolveMediaUrl(cleanRel);
        const webUrl = resolveMediaUrl(paired.webRelPath) ?? masterUrl;
        return {
          ...asset,
          ...(webUrl ? { webUrl } : {}),
          ...(masterUrl ? { masterUrl } : {}),
          ...(sectionUrl ? { sectionUrl } : {}),
        };
      }

      return {
        ...asset,
        ...(sectionUrl ? { sectionUrl } : {}),
      };
    });

    return TechnicalRecordSchema.parse({
      ...rec,
      webUrl: recordWebUrl,
      evidenceAssets: enrichedAssets,
    });
  });
}

export function buildTechnicalIndexManifest(
  records: TechnicalRecord[],
  profileName: string,
): TechnicalIndexManifest {
  const countsByVerificationStatus: Record<string, number> = {};
  const countsByVariantScope: Record<string, number> = {};
  let discrepancyCount = 0;

  for (const r of records) {
    countsByVerificationStatus[r.verificationStatus] =
      (countsByVerificationStatus[r.verificationStatus] ?? 0) + 1;
    countsByVariantScope[r.variantScope] = (countsByVariantScope[r.variantScope] ?? 0) + 1;
    discrepancyCount += r.discrepancies.length;
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    profile: profileName,
    totalRecords: records.length,
    domains: TECHNICAL_DOMAINS.map((domain) => ({
      domain,
      title: TECHNICAL_DOMAIN_LABELS[domain].title,
      recordCount: records.filter((r) => r.domain === domain).length,
      jsonlUrl: `/index/technical/${domain}.jsonl`,
    })),
    countsByVerificationStatus,
    countsByVariantScope,
    discrepancyCount,
  };
}
