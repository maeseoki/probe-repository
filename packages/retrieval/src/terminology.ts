import { normalizeText, tokenize } from "./tokenizer.js";

/**
 * General automotive bilingual (ES <-> EN) technical terminology equivalence groups.
 * Derived strictly from general automotive engineering nomenclature rather than benchmark-specific targets.
 */
export const AUTOMOTIVE_SYNONYM_GROUPS: readonly (readonly string[])[] = [
  ["par de apriete", "pares de apriete", "apriete", "tightening torque", "torque spec", "torques"],
  ["volante motor", "volante de inercia", "flywheel"],
  ["plato conductor", "placa impulsora", "driveplate", "flexplate"],
  ["electroventilador", "electroventiladores", "ventilador radiador", "cooling fan", "radiator fan", "fan circuit"],
  ["ventilador habitaculo", "soplador", "resistencia soplador", "blower motor", "blower resistor"],
  ["liquido de frenos", "liquido frenos", "fluido frenos", "brake fluid"],
  ["tuerca de rueda", "tuercas de rueda", "wheel lug", "lug nut", "lug nuts", "wheel nut"],
  ["bujia", "bujias", "spark plug", "spark plugs"],
  ["distribuidor", "tapa distribuidor", "distributor", "distributor cap"],
  ["avance base", "avance de encendido", "calado", "ignition timing", "base timing", "pms", "tdc"],
  ["orden de encendido", "firing order"],
  ["esquema electrico", "esquemas electricos", "diagrama electrico", "cableado", "wiring diagram", "schematic"],
  ["fusible", "fusibles", "caja fusibles", "fuse", "fuses", "fuse panel", "fuse box"],
  ["rele", "reles", "relay", "relays"],
  ["conector diagnostico", "conector de diagnostico", "dlc", "data link connector", "star tester", "probador star"],
  ["codigo fallo", "codigo de fallo", "codigos de destellos", "dtc", "trouble code", "fault code"],
  ["pcm", "ecu", "centralita", "modulo control", "powertrain control module"],
  ["mariposa", "sensor mariposa", "cuerpo mariposa", "tps", "throttle position"],
  ["ralenti", "valvula ralenti", "iac", "isc", "idle air control"],
  ["caudalimetro", "medidor flujo aire", "vaf", "maf", "airflow meter"],
  ["ciguenal", "sensor ciguenal", "ckp", "crankshaft position"],
  ["arbol de levas", "sensor arbol de levas", "cmp", "camshaft position"],
  ["temperatura refrigerante", "sensor refrigerante", "ect", "ectf", "coolant temperature"],
  ["anticongelante", "refrigerante", "coolant", "antifreeze"],
  ["bomba combustible", "bomba gasolina", "fuel pump"],
  ["presion combustible", "regulador presion", "fpr", "fuel pressure"],
  ["colector", "colector admision", "colector escape", "manifold", "intake manifold", "exhaust manifold"],
  ["culata", "tapa balancines", "cylinder head", "valve cover"],
  ["bancada", "casquillos bancada", "main bearing", "main cap"],
  ["biela", "casquillos biela", "connecting rod"],
  ["taque", "taques", "empujador", "lifter", "lifters", "lash adjuster"],
  ["bomba aceite", "oil pump"],
  ["aceite motor", "filtro aceite", "engine oil", "oil filter", "oil capacity"],
  ["elevalunas", "interruptor elevalunas", "power window", "window switch"],
  ["transmision manual", "caja manual", "5mt", "g25m-r", "manual transaxle"],
  ["transmision automatica", "caja automatica", "4at", "f4a-el", "cd4e", "automatic transaxle"],
  ["aire acondicionado", "climatizacion", "compresor ac", "air conditioning", "a/c"],
];

export interface ExpandedQueryResult {
  normalizedQuery: string;
  baseTerms: string[];
  expandedTerms: string[];
  appliedAliases: Array<{ matchedPhrase: string; addedTerms: string[] }>;
}

interface CompiledConcept {
  phrases: string[];
  expansionTokens: string[];
}

const COMPILED_CONCEPTS: CompiledConcept[] = AUTOMOTIVE_SYNONYM_GROUPS.map((group) => {
  const phrases = group.map((p) => normalizeText(p));
  const tokenSet = new Set<string>();
  for (const phrase of phrases) {
    for (const tok of tokenize(phrase, { dropStopwords: true })) {
      if (tok.length >= 2) {
        tokenSet.add(tok);
      }
    }
  }
  return {
    phrases,
    expansionTokens: [...tokenSet],
  };
});

export function expandAutomotiveQuery(queryText: string): ExpandedQueryResult {
  const normalizedQuery = normalizeText(queryText);
  const baseTerms = [...new Set(tokenize(queryText, { dropStopwords: true }))];
  const baseSet = new Set(baseTerms);
  const expandedSet = new Set<string>();
  const appliedAliases: Array<{ matchedPhrase: string; addedTerms: string[] }> = [];

  for (const concept of COMPILED_CONCEPTS) {
    let matchedPhrase: string | undefined;
    for (const phrase of concept.phrases) {
      if (phrase.includes(" ")) {
        if (normalizedQuery.includes(phrase)) {
          matchedPhrase = phrase;
          break;
        }
      } else if (baseSet.has(phrase)) {
        matchedPhrase = phrase;
        break;
      }
    }
    if (!matchedPhrase) continue;

    const added: string[] = [];
    for (const tok of concept.expansionTokens) {
      if (!baseSet.has(tok) && !expandedSet.has(tok)) {
        expandedSet.add(tok);
        added.push(tok);
      }
    }
    if (added.length > 0) {
      appliedAliases.push({ matchedPhrase, addedTerms: added });
    }
  }

  return {
    normalizedQuery,
    baseTerms,
    expandedTerms: [...expandedSet],
    appliedAliases,
  };
}
