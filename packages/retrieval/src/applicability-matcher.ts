import type { Applicability } from "@probe/core";
import { normalizeText } from "./tokenizer.js";

export type EngineCanonical =
  | "KL-DE 2.5L V6"
  | "FS-DE 2.0L I4"
  | "KL-ZE 2.5L V6"
  | "F2 2.2L I4"
  | "F2T 2.2L Turbo I4"
  | "3.0L Vulcan V6";

export type TransmissionFamily = "5MT" | "4AT";
export type MarketFamily = "Europe" | "US/Canada" | "Japan";
export type ModelFamily = "Probe" | "MX-6" | "626";

export type CompatibilityStatus =
  | "exact_exclusive"
  | "compatible_shared"
  | "unknown_applicability"
  | "incompatible";

export interface VariantFilterInput {
  year?: number | string;
  engine?: string;
  transmission?: string;
  market?: string;
  model?: string;
  generation?: string;
}

export interface QueryVariantIntent {
  models: ModelFamily[];
  years: number[];
  generation?: "1G" | "2G";
  engines: EngineCanonical[];
  transmissions: TransmissionFamily[];
  markets: MarketFamily[];
  fromExplicitFilters: {
    models: boolean;
    years: boolean;
    engines: boolean;
    transmissions: boolean;
    markets: boolean;
    generation: boolean;
  };
  unrecognizedExplicitFilters: Array<{ field: string; value: string }>;
}

export interface UnrecognizedFilterIssue {
  field: string;
  value: string;
  allowedHint: string;
}

export interface ApplicabilityAssessment {
  status: CompatibilityStatus;
  scoreMultiplier: number;
  isHardFilterMatch: boolean;
  matchedDimensions: string[];
  unknownDimensions: string[];
  incompatibleReasons: string[];
}

export function inferEngineFromString(text: string): EngineCanonical[] {
  const engines: EngineCanonical[] = [];
  const hasKlze = /\bkl-?ze\b/i.test(text);
  const hasVulcan = /\b(3[.,]0\s*l|vulcan)\b/i.test(text);
  const hasF2t = /\b(f2t|2[.,]2\s*l?\s*turbo)\b/i.test(text);
  const hasF2 = !hasF2t && /\b(f2|2[.,]2\s*l)\b/i.test(text);

  if (hasVulcan) engines.push("3.0L Vulcan V6");
  if (hasKlze) engines.push("KL-ZE 2.5L V6");
  if (hasF2t) engines.push("F2T 2.2L Turbo I4");
  if (hasF2) engines.push("F2 2.2L I4");

  // Generic "V6" implies 2.5L KL-DE only when neither Vulcan 3.0L nor KL-ZE was specified
  const explicitKlde = /\b(2[.,]5\s*l|kl-?de|klde|24\s*v|probe\s+gt)\b/i.test(text) && !hasKlze;
  const genericV6AsKlde = /\bv6\b/i.test(text) && !hasVulcan && !hasKlze;
  if (explicitKlde || genericV6AsKlde) {
    engines.push("KL-DE 2.5L V6");
  }

  // Generic "I4" / "4 cilindros" implies 2.0L FS-DE only when neither 2.2L F2 nor F2T was specified
  const explicitFsde = /\b(2[.,]0\s*l|fs-?de|fsde|16\s*v|probe\s+(?:base|se|gl))\b/i.test(text);
  const genericI4AsFsde = /\b(i4|4\s*cilindros?|four[- ]cylinder)\b/i.test(text) && !hasF2 && !hasF2t;
  if (explicitFsde || genericI4AsFsde) {
    engines.push("FS-DE 2.0L I4");
  }

  return [...new Set(engines)];
}

export function inferTransmissionFromString(
  text: string,
  isExplicitFilter = false,
): TransmissionFamily[] {
  const out: TransmissionFamily[] = [];
  if (
    /\b(5mt|g25m-?r|g5m-?r|transmisi[oó]n\s+manual|caja\s+manual|manual\s+transaxle|volante\s+(?:motor|de\s+inercia)|flywheel)\b/i.test(
      text,
    ) ||
    (isExplicitFilter && /\b(manual|mt|5v)\b/i.test(text))
  ) {
    out.push("5MT");
  }
  if (
    /\b(4at|4e?at|f4a-?el|cd4e|transmisi[oó]n\s+autom[aá]tica|caja\s+autom[aá]tica|automatic\s+transaxle|plato\s+conductor|driveplate|flexplate)\b/i.test(
      text,
    ) ||
    (isExplicitFilter && /\b(auto(?:matic|m[aá]tica)?|at)\b/i.test(text))
  ) {
    out.push("4AT");
  }
  return [...new Set(out)];
}

export function inferMarketFromString(text: string, isExplicitFilter = false): MarketFamily[] {
  const out: MarketFamily[] = [];
  if (
    /\b(europe[oa]?|espa[ñn]a|spain|spain\/es|cg\s*1577|cg\s*7488|eu\b|lhd)\b/i.test(text) ||
    (isExplicitFilter && /\b(es|uk|de|fr|global)\b/i.test(text))
  ) {
    out.push("Europe");
  }
  if (
    /\b(usdm|us\/canada|north\s*america|estadounidense|usa)\b/i.test(text) ||
    (isExplicitFilter && /\b(us|ca|canada|global)\b/i.test(text))
  ) {
    out.push("US/Canada");
  }
  if (/\b(japan|jdm)\b/i.test(text) || (isExplicitFilter && /\b(jp|global)\b/i.test(text))) {
    out.push("Japan");
  }
  return [...new Set(out)];
}

export function inferModelFromString(text: string): ModelFamily[] {
  const out: ModelFamily[] = [];
  if (/\bprobe\b/i.test(text)) out.push("Probe");
  if (/\bmx-?6\b/i.test(text)) out.push("MX-6");
  if (/\b(?:mazda\s+)?626\b/i.test(text)) out.push("626");
  return [...new Set(out)];
}

export function inferYearsFromString(text: string): number[] {
  const matches = text.match(/\b(19[89][0-9]|200[0-9])\b/g) ?? [];
  return [...new Set(matches.map((m) => Number.parseInt(m, 10)).filter((n) => !Number.isNaN(n)))].sort(
    (a, b) => a - b,
  );
}

export function validateExplicitVariantFilters(filters: VariantFilterInput): UnrecognizedFilterIssue[] {
  const issues: UnrecognizedFilterIssue[] = [];
  if (filters.year !== undefined && String(filters.year).trim() !== "") {
    const raw = String(filters.year).trim();
    const parsed = inferYearsFromString(raw);
    if (parsed.length === 0 || parsed.some((y) => y < 1988 || y > 2005)) {
      issues.push({
        field: "year",
        value: raw,
        allowedHint: "Model year within 1988–2005 (covered corpus: 1993–1997 Ford Probe 2G)",
      });
    }
  }
  if (filters.engine !== undefined && filters.engine.trim() !== "") {
    if (inferEngineFromString(filters.engine).length === 0) {
      issues.push({
        field: "engine",
        value: filters.engine,
        allowedHint: "Recognized engine token: KL-DE / 2.5L / V6, FS-DE / 2.0L / I4, KL-ZE, F2 / F2T, Vulcan 3.0L",
      });
    }
  }
  if (filters.transmission !== undefined && filters.transmission.trim() !== "") {
    if (inferTransmissionFromString(filters.transmission, true).length === 0) {
      issues.push({
        field: "transmission",
        value: filters.transmission,
        allowedHint: "Recognized transmission token: 5MT, G25M-R, G5M-R, 4AT, 4EAT, F4A-EL, CD4E, manual, automatic",
      });
    }
  }
  if (filters.market !== undefined && filters.market.trim() !== "") {
    if (inferMarketFromString(filters.market, true).length === 0) {
      issues.push({
        field: "market",
        value: filters.market,
        allowedHint: "Recognized market token: Europe / Spain / ES, US/Canada / USDM / USA, Japan / JDM, Global",
      });
    }
  }
  if (filters.model !== undefined && filters.model.trim() !== "") {
    if (inferModelFromString(filters.model).length === 0) {
      issues.push({
        field: "model",
        value: filters.model,
        allowedHint: "Recognized model token: Probe, MX-6, 626",
      });
    }
  }
  if (filters.generation !== undefined && filters.generation.trim() !== "") {
    if (!/\b(1g|2g)\b/i.test(filters.generation)) {
      issues.push({
        field: "generation",
        value: filters.generation,
        allowedHint: "Recognized generation token: 1G, 2G",
      });
    }
  }
  return issues;
}

export function inferVariantIntent(
  queryText: string,
  filters: VariantFilterInput = {},
): QueryVariantIntent {
  const qNorm = normalizeText(queryText);

  const hasModelFilter = Boolean(filters.model && filters.model.trim() !== "");
  const hasYearFilter = filters.year !== undefined && String(filters.year).trim() !== "";
  const hasEngineFilter = Boolean(filters.engine && filters.engine.trim() !== "");
  const hasTransFilter = Boolean(filters.transmission && filters.transmission.trim() !== "");
  const hasMarketFilter = Boolean(filters.market && filters.market.trim() !== "");
  const hasGenFilter = Boolean(filters.generation && filters.generation.trim() !== "");

  const explicitModels = hasModelFilter ? inferModelFromString(filters.model!) : [];
  const explicitYears = hasYearFilter ? inferYearsFromString(String(filters.year)) : [];
  const explicitEngines = hasEngineFilter ? inferEngineFromString(filters.engine!) : [];
  const explicitTrans = hasTransFilter ? inferTransmissionFromString(filters.transmission!, true) : [];
  const explicitMarkets = hasMarketFilter ? inferMarketFromString(filters.market!, true) : [];
  const explicitGen = hasGenFilter
    ? /\b1g\b/i.test(filters.generation!)
      ? "1G"
      : /\b2g\b/i.test(filters.generation!)
        ? "2G"
        : undefined
    : undefined;

  const unrecognizedExplicitFilters = validateExplicitVariantFilters(filters).map(
    ({ field, value }) => ({ field, value }),
  );

  const queryModels = inferModelFromString(qNorm);
  const queryYears = inferYearsFromString(qNorm);
  const queryEngines = inferEngineFromString(qNorm);
  const queryTrans = inferTransmissionFromString(qNorm);
  const queryMarkets = inferMarketFromString(qNorm);
  const queryGen = /\b1g\b|1988\s*[-–]\s*1992/i.test(qNorm)
    ? "1G"
    : /\b2g\b|1993\s*[-–]\s*1997/i.test(qNorm)
      ? "2G"
      : undefined;

  return {
    models: hasModelFilter ? explicitModels : queryModels,
    years: hasYearFilter ? explicitYears : queryYears,
    generation: hasGenFilter ? explicitGen : queryGen,
    engines: hasEngineFilter ? explicitEngines : queryEngines,
    transmissions: hasTransFilter ? explicitTrans : queryTrans,
    markets: hasMarketFilter ? explicitMarkets : queryMarkets,
    fromExplicitFilters: {
      models: hasModelFilter,
      years: hasYearFilter,
      engines: hasEngineFilter,
      transmissions: hasTransFilter,
      markets: hasMarketFilter,
      generation: hasGenFilter,
    },
    unrecognizedExplicitFilters,
  };
}

function docTransmissionFamilies(transmissions: readonly string[]): {
  known: Set<TransmissionFamily>;
  isUnknown: boolean;
} {
  const known = new Set<TransmissionFamily>();
  for (const t of transmissions) {
    if (t === "unknown") continue;
    if (/5mt|g25m|g5m/i.test(t)) known.add("5MT");
    if (/4at|f4a|cd4e/i.test(t)) known.add("4AT");
  }
  return { known, isUnknown: known.size === 0 };
}

function docMarketFamilies(markets: readonly string[]): {
  known: Set<MarketFamily>;
  isUnknown: boolean;
  isGlobal: boolean;
} {
  const known = new Set<MarketFamily>();
  let isGlobal = false;
  for (const m of markets) {
    if (m === "unknown") continue;
    if (m === "Global") {
      isGlobal = true;
      continue;
    }
    if (/europe|spain/i.test(m)) known.add("Europe");
    if (/us\/canada|usdm|north\s*america/i.test(m)) known.add("US/Canada");
    if (/japan/i.test(m)) known.add("Japan");
  }
  return { known, isUnknown: known.size === 0 && !isGlobal, isGlobal };
}

export function assessApplicability(
  applicability: Applicability,
  intent: QueryVariantIntent,
  options: {
    variantScope?: string;
    includeUnknown?: boolean;
  } = {},
): ApplicabilityAssessment {
  const includeUnknown = options.includeUnknown ?? true;
  const matchedDimensions: string[] = [];
  const unknownDimensions: string[] = [];
  const incompatibleReasons: string[] = [];
  let scoreMultiplier = 1.0;
  let hasSharedOverlap = false;
  let hardMismatch = false;

  // Record inherently unknown fields cleanly so callers never hide uncertainty
  if (applicability.generation === "unknown") unknownDimensions.push("generation");
  if (applicability.years === "unknown") unknownDimensions.push("years");
  if (applicability.engines.every((e) => e === "unknown")) unknownDimensions.push("engines");
  if (applicability.transmissions.every((t) => t === "unknown")) unknownDimensions.push("transmissions");
  if (applicability.markets.every((m) => m === "unknown")) unknownDimensions.push("markets");
  if (applicability.model === "unknown") unknownDimensions.push("model");

  // 1. Model compatibility (Ford Probe default archive context vs Mazda 626 / MX-6)
  const docModel = applicability.model;
  const docIs626OnlyRef = options.variantScope === "mazda_626_mx6_reference_only";
  const docModels = inferModelFromString(docModel);
  if (intent.models.length > 0) {
    if (docModel === "unknown") {
      if (!includeUnknown && intent.fromExplicitFilters.models) hardMismatch = true;
      scoreMultiplier *= 0.88;
    } else if (docIs626OnlyRef && !intent.models.includes("626") && !intent.models.includes("MX-6")) {
      incompatibleReasons.push("Documento de referencia exclusivo Mazda 626/MX-6");
      scoreMultiplier *= 0.25;
      if (intent.fromExplicitFilters.models) hardMismatch = true;
    } else {
      const overlapsModel = intent.models.some((m) => docModels.includes(m));
      if (!overlapsModel) {
        incompatibleReasons.push(`Modelo ${docModel} fuera del objetivo ${intent.models.join("/")}`);
        scoreMultiplier *= 0.25;
        if (intent.fromExplicitFilters.models) hardMismatch = true;
      } else {
        matchedDimensions.push("model");
        if (intent.models.length === 1 && docModels.length === 1 && !docIs626OnlyRef) {
          scoreMultiplier *= 1.15;
        } else {
          hasSharedOverlap = true;
          scoreMultiplier *= 0.96;
        }
      }
    }
  } else {
    // No explicit model requested: keep Ford Probe native docs slightly above multi-platform/626-only docs
    if (docIs626OnlyRef) {
      scoreMultiplier *= 0.55;
    } else if (docModel === "Probe") {
      scoreMultiplier *= 1.08;
    }
  }

  // 2. Generation compatibility
  if (intent.generation) {
    if (applicability.generation === "unknown") {
      if (!includeUnknown && intent.fromExplicitFilters.generation) hardMismatch = true;
      scoreMultiplier *= 0.85;
    } else if (applicability.generation.startsWith(intent.generation)) {
      matchedDimensions.push("generation");
      scoreMultiplier *= 1.08;
    } else if (applicability.generation === "1G/2G") {
      matchedDimensions.push("generation");
      hasSharedOverlap = true;
    } else {
      incompatibleReasons.push(
        `Generación ${applicability.generation} incompatible con ${intent.generation}`,
      );
      scoreMultiplier *= 0.25;
      if (intent.fromExplicitFilters.generation) hardMismatch = true;
    }
  }

  // 3. Year compatibility
  if (intent.years.length > 0) {
    if (applicability.years === "unknown") {
      if (!includeUnknown && intent.fromExplicitFilters.years) hardMismatch = true;
      if (intent.fromExplicitFilters.years) scoreMultiplier *= 0.92;
    } else {
      const yr = applicability.years;
      const overlapsYear = intent.years.some((y) => y >= yr.from && y <= yr.to);
      if (!overlapsYear) {
        incompatibleReasons.push(
          `Rango de años ${yr.from}–${yr.to} no incluye ${intent.years.join(", ")}`,
        );
        scoreMultiplier *= 0.35;
        if (intent.fromExplicitFilters.years) hardMismatch = true;
      } else {
        matchedDimensions.push("years");
        const span = yr.to - yr.from + 1;
        if (span <= intent.years.length + 1) {
          scoreMultiplier *= 1.12;
        } else {
          hasSharedOverlap = true;
        }
      }
    }
  }

  // 4. Engine compatibility
  const docEngines = applicability.engines.filter((e) => e !== "unknown");
  if (intent.engines.length > 0) {
    if (docEngines.length === 0) {
      if (!includeUnknown && intent.fromExplicitFilters.engines) hardMismatch = true;
      if (intent.fromExplicitFilters.engines) scoreMultiplier *= 0.9;
    } else {
      const overlapsEngine = intent.engines.some((e) => docEngines.includes(e));
      if (!overlapsEngine) {
        incompatibleReasons.push(
          `Motor [${docEngines.join(", ")}] incompatible con [${intent.engines.join(", ")}]`,
        );
        scoreMultiplier *= 0.28;
        if (intent.fromExplicitFilters.engines) hardMismatch = true;
      } else {
        matchedDimensions.push("engines");
        if (docEngines.length <= intent.engines.length) {
          // Single-variant / exact engine match is preferred cleanly over multi-engine umbrella docs
          scoreMultiplier *= 1.24;
        } else {
          hasSharedOverlap = true;
          scoreMultiplier *= 0.9;
        }
      }
    }
  }

  // 5. Transmission compatibility
  const docTrans = docTransmissionFamilies(applicability.transmissions);
  if (intent.transmissions.length > 0) {
    if (docTrans.isUnknown) {
      if (!includeUnknown && intent.fromExplicitFilters.transmissions) hardMismatch = true;
      // Preserve unknown cleanly without penalizing natural-language queries
      if (intent.fromExplicitFilters.transmissions) scoreMultiplier *= 0.94;
    } else {
      const overlapsTrans = intent.transmissions.some((t) => docTrans.known.has(t));
      if (!overlapsTrans) {
        incompatibleReasons.push(
          `Transmisión [${applicability.transmissions.join(", ")}] incompatible con [${intent.transmissions.join(", ")}]`,
        );
        scoreMultiplier *= 0.35;
        if (intent.fromExplicitFilters.transmissions) hardMismatch = true;
      } else {
        matchedDimensions.push("transmissions");
        if (docTrans.known.size <= intent.transmissions.length) {
          scoreMultiplier *= 1.14;
        } else {
          hasSharedOverlap = true;
          scoreMultiplier *= 0.94;
        }
      }
    }
  }

  // 6. Market compatibility
  const docMarkets = docMarketFamilies(applicability.markets);
  if (intent.markets.length > 0) {
    if (docMarkets.isUnknown) {
      if (!includeUnknown && intent.fromExplicitFilters.markets) hardMismatch = true;
      if (intent.fromExplicitFilters.markets) scoreMultiplier *= 0.94;
    } else if (docMarkets.isGlobal) {
      matchedDimensions.push("markets");
      hasSharedOverlap = true;
    } else {
      const overlapsMarket = intent.markets.some((m) => docMarkets.known.has(m));
      if (!overlapsMarket) {
        incompatibleReasons.push(
          `Mercado [${applicability.markets.join(", ")}] distinto de [${intent.markets.join(", ")}]`,
        );
        scoreMultiplier *= 0.52;
        if (intent.fromExplicitFilters.markets) hardMismatch = true;
      } else {
        matchedDimensions.push("markets");
        if (docMarkets.known.size <= intent.markets.length) {
          scoreMultiplier *= 1.08;
        } else {
          hasSharedOverlap = true;
        }
      }
    }
  }

  if (intent.unrecognizedExplicitFilters.length > 0) {
    hardMismatch = true;
    scoreMultiplier = 0;
    for (const issue of intent.unrecognizedExplicitFilters) {
      incompatibleReasons.push(
        `Filtro explícito '${issue.field}=${issue.value}' no reconocido o fuera del catálogo soportado.`,
      );
    }
  }

  let status: CompatibilityStatus;
  if (incompatibleReasons.length > 0) {
    status = "incompatible";
  } else if (unknownDimensions.length > 0 && matchedDimensions.length === 0) {
    status = "unknown_applicability";
  } else if (hasSharedOverlap) {
    status = "compatible_shared";
  } else if (matchedDimensions.length > 0) {
    status = "exact_exclusive";
  } else if (unknownDimensions.length > 0) {
    status = "unknown_applicability";
  } else {
    status = "compatible_shared";
  }

  const isHardFilterMatch = !hardMismatch;
  return {
    status,
    scoreMultiplier: Number(scoreMultiplier.toFixed(4)),
    isHardFilterMatch,
    matchedDimensions,
    unknownDimensions,
    incompatibleReasons,
  };
}
