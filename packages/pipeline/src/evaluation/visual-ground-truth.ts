import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { padPageNumber } from "@probe/core";

export interface VerifiedTableGroundTruth {
  tableId: string;
  description: string;
  rows: string[][];
}

export interface VerifiedPageGroundTruth {
  sourceId: string;
  physicalPage: number;
  verifiedPrintedPage: string;
  verifiedBy: string;
  verifiedAt: string;
  evidenceImages: string[];
  verificationScope:
    | "full_page_text_and_table"
    | "full_page_text"
    | "prose_and_tokens"
    | "key_tokens_and_table"
    | "key_tokens_and_layout";
  /**
   * Exact text transcribed strictly by direct visual inspection of the preserved
   * page image(s). Used ONLY when complete page/prose transcription was visually verified.
   */
  referenceText?: string;
  /**
   * Visually verified technical numbers, torque ranges, dimensions, pin labels,
   * wire colors, or reference codes present on the page image.
   */
  referenceNumericTokens: string[];
  /**
   * Visually verified table rows (exact cell alignment) checked against master/web images.
   */
  referenceTables?: VerifiedTableGroundTruth[];
  /**
   * Human visual comparison of master PNG vs web WebP legibility and layout/table findings.
   */
  visualInspectionNotes: string;
}

/**
 * Curated visual ground truth verified directly against preserved .master.png / .web.webp
 * images during Wave 1 evaluation (never synthesized or copied from unverified OCR).
 */
export const BUILTIN_VERIFIED_VISUAL_GROUND_TRUTH: VerifiedPageGroundTruth[] = [
  {
    sourceId: "ford-training-es",
    physicalPage: 4,
    verifiedPrintedPage: "2",
    verifiedBy: "Test sub-agent direct visual inspection (p0004.master.png + p0004.web.webp)",
    verifiedAt: "2026-11-30",
    evidenceImages: [
      "corpus/ford-training-es/pages/p0004.master.png",
      "corpus/ford-training-es/pages/web/p0004.web.webp",
    ],
    verificationScope: "full_page_text_and_table",
    referenceText:
      "GENERAL Dimesiones del vehículo Dimensiones (mm) A = Largo máximo 4544 B = Anchura total (excluyendo espejos retrovisores exteriores) 1773 C = Altura total 1315 D = Batalla 2614 E = Ancho de vía delantera 1510 trasera 1510 2 Capacitación técnica",
    referenceNumericTokens: ["4544", "1773", "1315", "2614", "1510", "2"],
    referenceTables: [
      {
        tableId: "tbl:ford-training-es:p0004-01",
        description: "Dimensiones exteriores del vehículo (Ford Probe 24V, mm)",
        rows: [
          ["A = Largo máximo", "4544"],
          ["B = Anchura total (excluyendo espejos retrovisores exteriores)", "1773"],
          ["C = Altura total", "1315"],
          ["D = Batalla", "2614"],
          ["E = Ancho de vía delantera", "1510"],
          ["trasera", "1510"],
        ],
      },
    ],
    visualInspectionNotes:
      "Maestro PNG (1179x1622) y WebP lossless idénticos en legibilidad. El OCR crudo leyó '1373' en fila B, pero el override verificado (tbl_ford-training-es_p0004-01.override.json) corrige la tabla a '1773'. Defecto residual: el override fija 2 columnas pero las filas no parcheadas conservan 3 columnas con relleno vacío y 'E = Ancho de vía | delantera | 1510' queda desplazado respecto a 'columns' (length 2).",
  },
  {
    sourceId: "ford-training-es",
    physicalPage: 60,
    verifiedPrintedPage: "57",
    verifiedBy: "Test sub-agent direct visual inspection (p0060.web.webp)",
    verifiedAt: "2026-11-30",
    evidenceImages: ["corpus/ford-training-es/pages/web/p0060.web.webp"],
    verificationScope: "key_tokens_and_layout",
    referenceNumericTokens: [
      "57",
      "1Q",
      "BOO",
      "W/GN",
      "1R",
      "2E",
      "ECT",
      "R/GN",
      "1D",
      "SML",
      "W/R",
      "1F",
      "STO",
      "LG/R",
      "1I",
      "STI",
      "R/W",
      "1B",
      "VPWR",
      "R/BK",
      "1A",
      "KAPWR",
      "1E",
      "MIL",
      "2K",
      "IAT",
      "2F",
      "TP",
    ],
    visualInspectionNotes:
      "Esquema PCM denso (Fig. 60). WebP lossless legible para los pines y colores principales (SML W/R, STO LG/R, STI R/W, VPWR R/BK). Confianza OCR baja (50.4%) y visualFallbackPreserved=true clasificados correctamente. En Markdown la máscara de full_page_extract limpia el ruido, aunque no inserta bloque de llamada de figura dentro del cuerpo por filtrar extractionMode==='full_page_extract'.",
  },
  {
    sourceId: "ford-training-es",
    physicalPage: 65,
    verifiedPrintedPage: "62",
    verifiedBy: "Test sub-agent direct visual inspection (p0065.web.webp)",
    verifiedAt: "2026-11-30",
    evidenceImages: ["corpus/ford-training-es/pages/web/p0065.web.webp"],
    verificationScope: "prose_and_tokens",
    referenceText:
      '3. Conectar el probador STAR: Apagar el encendido. Conectar el probador STAR al conector de diagnóstico con la ayuda del cable adaptador, Fig. 61 y 62. Encender el adaptador Probe en la posición PCM o ECU (ver figura 62). 4. Realizar prueba con motor apagado: Probador STAR en posición ENCENDIDO; emitirá una señal auditiva y se visualizará la figura "888" durante dos segundos. Pulsar el botón MEM/TEST. Abrir el encendido. Después de recibir todos los códigos pulsar el botón MEM/TEST y llamar a la totalidad de los códigos almacenados en la memoria del probador STAR. Registrar códigos El probador del STAR permanece conectado para nuevas pruebas. Nota: Cuando la prueba se repite, solo los errores que surjan de las averías permanentes se indicarán. Los códigos de error que se originen de averías temporales son borrados. Fig. 61. Ubicación del conector DLC 1 Conector de diagnóstico (DLC) 2 Batería Fig. 62. Conector del probador STAR 1 Probador EMAT STAR 1682083 2 Cable adaptador Probe 1682085 3 Conector para diagnóstico (DLC) 4 Cable adaptador Probe 0132084 5 Probador Loewener STAR 132082',
    referenceNumericTokens: [
      "61",
      "62",
      "888",
      "1682083",
      "1682085",
      "0132084",
      "132082",
    ],
    visualInspectionNotes:
      "Mejora clara respecto al piloto: XY-Cut + enmascarado de figuras elimina las etiquetas internas del DLC (VPWR, ABS STO, SML, GND) que antes interrumpían el paso 4 y la Nota. Defectos menores residuales: el ancla de Fig. 61 se inserta entre paso 3 y paso 4, la línea '2 Batería' se degrada a 'Pa' y los números verticales 1-5 de Fig. 62 se leen como 'UU bh YN'.",
  },
  {
    sourceId: "ford-training-es",
    physicalPage: 89,
    verifiedPrintedPage: "86",
    verifiedBy: "Test sub-agent direct visual inspection (p0089.web.webp)",
    verifiedAt: "2026-11-30",
    evidenceImages: ["corpus/ford-training-es/pages/web/p0089.web.webp"],
    verificationScope: "key_tokens_and_table",
    referenceNumericTokens: [
      "86",
      "-18",
      "10W30",
      "5W30",
      "75W90",
      "MERCON",
      "ESE-M2C153-E",
      "ESW-M1C87-A",
      "ESA-M6C25-A",
      "ESA-M1C172-A",
      "ESR-M1C159-A",
      "ESA-M1C75-B",
      "ESA-M97B44-A",
    ],
    referenceTables: [
      {
        tableId: "tbl:ford-training-es:p0089-01",
        description: "Especificaciones oficiales Ford de lubricantes y refrigerantes (filas de 1 línea verificadas)",
        rows: [
          ["Punto de lubricación", "Lubricante/refrigerante", "Especificación Ford"],
          ["Servodirección (mecanismo de direccicón)", "Grasa de transmisión", "ESW-M1C87-A"],
          ["Sistema de frenos (Bomba de frenos)", "Líquido de frenos", "ESA-M6C25-A"],
          ["Pinza de freno, clavija y aislador", "Grasa lubricante", "ESA-M1C172-A"],
          ["Cable del freno de mano", "Grasa lubricante", "ESR-M1C159-A"],
          ["Casquillo del pedal de embrague", "Grasa lubricante permanente", "ESA-M1C75-B"],
          ["Circuito de refrigeración", "Refrigerante", "ESA-M97B44-A"],
          ["Cojinete de rueda trasero", "Grasa lubricante permanente", "ESA-M1C75-B"],
          ["Cerradura del capó", "Lubricante de uso general", "ESR-M1C159-A"],
        ],
      },
    ],
    visualInspectionNotes:
      "Tabla nítida en WebP lossless; 100% de códigos Ford recuperados. Defecto tabular residual: líneas verticales de borde ('|') fusionan columnas 2 y 3 en algunas filas (p. ej. 'Grasa lubricante permanente | ESA-M1C75-B' en una sola celda) y las continuaciones multilínea de columna 2 se rompen en filas separadas.",
  },
  {
    sourceId: "ford-workshop-es",
    physicalPage: 390,
    verifiedPrintedPage: "03-01A-37",
    verifiedBy: "Test sub-agent direct visual inspection (p0390.web.webp)",
    verifiedAt: "2026-11-30",
    evidenceImages: ["corpus/ford-workshop-es/pages/web/p0390.web.webp"],
    verificationScope: "key_tokens_and_layout",
    referenceNumericTokens: [
      "2,0L",
      "16-070",
      "15-030A",
      "21-068A",
      "EA21572-A",
      "03-04A",
      "01-02",
      "03-12A",
      "03-03A",
      "12/93",
      "03-01A-37",
    ],
    visualInspectionNotes:
      "Imagen WebP (2484x3508 lossless) totalmente nítida. Dos fallos críticos en conversión: (1) el normBox curado [0.05,0.13,0.50,0.43] cubre la lista 'Herramientas necesarias' (16-070, 15-030A, 21-068A) borrándola del Markdown mientras deja sin enmascarar la mitad derecha/inferior de EA21572-A; (2) el bloque inferior a 2 columnas (NOTA/AVISO/pasos 1-2 vs pasos 3-8) sigue intercalado en horizontal porque Tesseract PSM 3 fusiona ambas columnas en una misma línea TSV.",
  },
  {
    sourceId: "ford-workshop-es",
    physicalPage: 515,
    verifiedPrintedPage: "03-01B-72",
    verifiedBy: "Test sub-agent direct visual inspection (p0515.web.webp)",
    verifiedAt: "2026-11-30",
    evidenceImages: ["corpus/ford-workshop-es/pages/web/p0515.web.webp"],
    verificationScope: "key_tokens_and_layout",
    referenceNumericTokens: [
      "2,5L",
      "86",
      "38-51",
      "87",
      "88",
      "37-44",
      "89",
      "90",
      "91",
      "92",
      "93",
      "94",
      "19-25",
      "95",
      "A16550-B",
      "A17142-B",
      "PA18492-A",
      "PA18405-A",
      "PA18406-A",
      "03-01B-72",
    ],
    visualInspectionNotes:
      "Regresión grave por enmascarado de figura: la imagen WebP es nítida y el OCR crudo alcanza 92.42%, pero el blueprint curado [0.03,0.07,0.90,0.91] (73.1% del área) usa extractionMode='page_region_render', haciendo que layout-analyzer elimine casi toda la prosa (pasos 86-95 y pares 38-51, 37-44, 19-25 Nm) del Markdown generado.",
  },
  {
    sourceId: "ford-workshop-es",
    physicalPage: 544,
    verifiedPrintedPage: "03-01B-101",
    verifiedBy: "Test sub-agent direct visual inspection (p0544.master.png + p0544.web.webp)",
    verifiedAt: "2026-11-30",
    evidenceImages: [
      "corpus/ford-workshop-es/pages/p0544.master.png",
      "corpus/ford-workshop-es/pages/web/p0544.web.webp",
    ],
    verificationScope: "key_tokens_and_table",
    referenceNumericTokens: [
      "29-41",
      "19-25",
      "38-44",
      "157-166",
      "8-10",
      "74-103",
      "67-93",
      "44-60",
      "40-55",
      "32-46",
      "38-51",
      "12-17",
      "25-34",
      "123-140",
      "61-67",
      "18-26",
      "68-99",
      "86-116",
      "43-61",
      "74-102",
      "75-104",
      "31-46",
      "16-22",
      "94-126",
      "89-117",
      "03-01B-101",
    ],
    referenceTables: [
      {
        tableId: "tbl:ford-workshop-es:p0544-01",
        description: "Muestra verificada de 16 filas críticas (Bloques 1 y 2) de pares de apriete Motor 2,5L (Nm)",
        rows: [
          ["Tapón de vaciado del cárter", "29-41"],
          ["Tornillo tipo Allen de polea tensora", "38-44"],
          ["Tornillo de la polea/amortiguador de vibraciones del cigüeñal", "157-166"],
          ["Tornillos de la polea de la bomba del agua", "8-10"],
          ["Tornillos del tensor automático de la correa", "19-25"],
          ["Tuercas del soporte derecho del motor", "74-103"],
          ["Tornillo pasante del soporte derecho del motor", "67-93"],
          ["Tornillos del cárter inferior", "19-25"],
          ["Tuercas del tubo de entrada al catalizador", "40-55"],
          ["Emisor de señal de presión del aceite", "12-17"],
          ["Tuerca del enfriador de aceite", "25-34"],
          ["Tornillos del volante", "61-67"],
          ["Tornillos del plato conductor", "18-26"],
          ["Tornillos soporte montaje derecho del motor", "43-61"],
          ["Tornillos del travesaño", "94-126"],
          ["Tuercas de las ruedas", "89-117"],
        ],
      },
    ],
    visualInspectionNotes:
      "Maestro 600 DPI (4968x7016) y WebP lossless (2484x3508) igualmente legibles. Gran acierto de table-extractor: detecta y separa limpiamente los 2 bloques paralelos ('--- Bloque 2 ---') sin mezclar filas izquierda/derecha como ocurría en el piloto. Carencias residuales: los bordes verticales de tabla ('|') entran en celdas OCR ('| 61-67 |') y las filas con celda Nm vacía ('véase el texto') provocan fusiones indebidas de 3 filas en Bloque 2 (43-61 y 74-102 absorbidas en la fila 86-116).",
  },
  {
    sourceId: "ford-workshop-es",
    physicalPage: 649,
    verifiedPrintedPage: "03-05A-6",
    verifiedBy: "Test sub-agent direct visual inspection (p0649.web.webp)",
    verifiedAt: "2026-11-30",
    evidenceImages: ["corpus/ford-workshop-es/pages/web/p0649.web.webp"],
    verificationScope: "key_tokens_and_layout",
    referenceNumericTokens: [
      "2,0L",
      "48.000",
      "30.000",
      "A20165-A",
      "A20166-A",
      "03-05A-6",
      "12/93",
    ],
    visualInspectionNotes:
      "WebP (2484x3508 lossless) conserva ambas ilustraciones (A20165-A, A20166-A), el margen izquierdo y el folio 03-05A-6. Regresión grave en Markdown: el blueprint curado [0.02,0.03,0.96,0.97] (88.4% área) con extractionMode='page_region_render' enmascaró el 100% de la prosa técnica pese a una confianza OCR del 96%.",
  },
  {
    sourceId: "haynes",
    physicalPage: 50,
    verifiedPrintedPage: "1-23",
    verifiedBy: "Test sub-agent direct visual inspection (p0050.web.webp)",
    verifiedAt: "2026-11-30",
    evidenceImages: ["corpus/haynes/pages/web/p0050.web.webp"],
    verificationScope: "key_tokens_and_layout",
    referenceNumericTokens: [
      "1-23",
      "22.7",
      "23.5",
      "23.10",
      "1997",
      "30,000",
      "24",
      "SPOUT",
      "TEN",
      "GND",
      "VECI",
    ],
    visualInspectionNotes:
      "WebP preserva nítidamente las fotos y el diagrama DLC (GND-TEN). Los 3 recortes curados están bien acotados (7.5%, 7.7%, 14.3% área) y no borran prosa. Carencia pendiente: el texto inferior a 3 columnas (Sección 22 vs Sección 23 pasos 1-6 vs pasos 7-12) sigue intercalándose línea a línea en el Markdown.",
  },
  {
    sourceId: "haynes",
    physicalPage: 74,
    verifiedPrintedPage: "2B-1",
    verifiedBy: "Test sub-agent direct visual inspection (p0074.web.webp + overrides/haynes/pages/p0074.override.json)",
    verifiedAt: "2026-11-30",
    evidenceImages: ["corpus/haynes/pages/web/p0074.web.webp"],
    verificationScope: "key_tokens_and_layout",
    referenceNumericTokens: [
      "2B-1",
      "3.33",
      "2.92",
      "152.2",
      "2.5",
      "1-3-5",
      "2-4-6",
      "1-2-3-4-5-6",
      "1993",
      "1998",
    ],
    visualInspectionNotes:
      "En p0074.web.webp se lee claramente '152.2 cubic inches (2.5 liters)', 'Rear bank 1-3-5', 'Front bank 2-4-6' y 'Firing order 1-2-3-4-5-6'. El OCR crudo sigue produciendo '462.2', '2.6', '24-6' y '1-2-3-4-6-6'; el override de página (overrides/haynes/pages/p0074.override.json) inyecta correctamente la nota verificada en el Markdown y actualiza reviewStatus='reviewed'. Regresión grave: el recorte curado [0.02,0.08,0.97,0.94] (81.7% área, page_region_render) enmascaró el 100% del cuerpo textual/especificaciones en el Markdown.",
  },
  {
    sourceId: "haynes",
    physicalPage: 75,
    verifiedPrintedPage: "2B-2",
    verifiedBy: "Test sub-agent direct visual inspection (p0075.master.png + p0075.web.webp + overrides/haynes/tables/tbl_haynes_p0075-01.override.json)",
    verifiedAt: "2026-11-30",
    evidenceImages: [
      "corpus/haynes/pages/p0075.master.png",
      "corpus/haynes/pages/web/p0075.web.webp",
    ],
    verificationScope: "key_tokens_and_table",
    referenceNumericTokens: [
      "2B-2",
      "0.0087",
      "0.0078",
      "0.0051",
      "1.842",
      "28 to 38",
      "14 to 18",
      "71 to 88",
      "116 to 122",
      "27 to 32",
      "90 to 103",
      "98 to 123",
      "17 to 19",
      "90-degrees",
      "45 to 49",
      "45 to 70",
      "54 to 76",
      "50 to 68",
      "55 to 77",
      "63 to 86",
      "32 to 44",
      "41 to 59",
    ],
    referenceTables: [
      {
        tableId: "tbl:haynes:p0075-01",
        description: "Especificaciones de bomba de aceite y pares de apriete 2.5L V6 (Haynes 2B-2, muestra de 20 filas verificadas)",
        rows: [
          ["Driven rotor-to-pump body clearance", "0.0087 inch maximum"],
          ["Rotor tip clearance", "0.0078 inch maximum"],
          ["Clearance over rotors", "0.0051 inch maximum"],
          ["Relief spring length", "1.842 inches"],
          ["Air conditioning compressor bracket mounting bolts", "28 to 38"],
          ["Intake manifold bolts/nuts", "14 to 18"],
          ["Exhaust manifold bolts/nuts", "14 to 18"],
          ["Exhaust manifold heat shield bolts", "71 to 88 in-lbs"],
          ["Crankshaft damper bolt", "116 to 122"],
          ["Timing belt cover bolts", "71 to 88 in-lbs"],
          ["Idler pulley bolts", "28 to 38"],
          ["Timing belt tensioner bolt", "27 to 32"],
          ["Timing belt tensioner arm bolts", "14 to 18"],
          ["Camshaft sprocket bolts", "90 to 103"],
          ["Camshaft bearing cap bolts", "98 to 123 in-lbs"],
          ["Oil pump mounting bolts", "14 to 18"],
          ["Flywheel/driveplate bolts*", "45 to 49"],
          ["Valve cover nuts", "45 to 70 in-lbs"],
          ["Insulator-to-crossmember nuts", "55 to 77"],
          ["Mount to transaxle bolts", "41 to 59"],
        ],
      },
    ],
    visualInspectionNotes:
      "Maestro PNG y WebP igualmente legibles. BUG CRÍTICO DETECTADO: splitParallelTableBlocks dividió erróneamente esta tabla única clave-valor con puntos guía en 2 bloques verticales ('--- Bloque 2 ---'), dejando las descripciones sin valor en Bloque 1 (salvo las 2 filas parcheadas por override a '14 to 18') y los valores huérfanos en Bloque 2 (donde persisten '1410 18' sin parchear y un error OCR no detectado previamente: '56 to 77' frente al real '55 to 77' en Front mount Insulator-to-crossmember nuts). Además, el override marcó reviewStatus='human_verified' sobre la tabla estructuralmente partida.",
  },
  {
    sourceId: "haynes",
    physicalPage: 132,
    verifiedPrintedPage: "3-18",
    verifiedBy: "Test sub-agent direct visual inspection (p0132.web.webp)",
    verifiedAt: "2026-11-30",
    evidenceImages: ["corpus/haynes/pages/web/p0132.web.webp"],
    verificationScope: "full_page_text",
    referenceText:
      "3-18 Chapter 3 Cooling, heating and air conditioning systems carefully remove the orifice tube, noting the direction it faces in the refrigerant line. 4 The orifice tube acts to meter the refrigerant, changing it from high-pressure liquid to low-pressure liquid. It is possible to reuse the orifice tube if: a) The screens aren't plugged with grit or foreign material b) Neither screen is torn c) The plastic housing over the screens is intact d) The brass orifice inside the plastic housing is unrestricted Installation 5 Installation is the reverse of removal. Be sure to insert the expansion tube with the shorter end in first, toward the evaporator. Caution: Always use a new O-ring when installing the expansion tube. 6 Retighten the fitting and refrigerant line, then have the system evacuated, recharged and leak-tested by the shop that discharged it.",
    referenceNumericTokens: ["3-18", "3", "4", "5", "6"],
    visualInspectionNotes:
      "Anomalía partial_crop (1183x409 px) y estado illegible_or_damaged + visualFallbackPreserved=true detectados correctamente. BUGS DETECTADOS: (1) region-detector clasificó el fondo gris del papel Haynes (lum < 228) como una figura de 88.7% del área (fig:haynes:p0132-01), haciendo que layout-analyzer borrara el 100% del texto de la sección Markdown pese a que el OCR crudo tenía muy bajo CER (~2%); (2) al procesar páginas fuera de structure.json (p195, p250), el bucket fallback 00-piloto-general (rango 1..343) sobrescribió chapterId/sectionId en p0132.json.",
  },
  {
    sourceId: "haynes",
    physicalPage: 320,
    verifiedPrintedPage: "12-64",
    verifiedBy: "Test sub-agent direct visual inspection (p0320.web.webp)",
    verifiedAt: "2026-11-30",
    evidenceImages: ["corpus/haynes/pages/web/p0320.web.webp"],
    verificationScope: "key_tokens_and_layout",
    referenceNumericTokens: [
      "12-64",
      "20A",
      "15A",
      "YEL/RED",
      "WHT/GRN",
      "BLK/YEL",
      "BLU/RED",
      "BLU/WHT",
      "GRN/ORG",
      "GRN/WHT",
      "2.5L",
      "2.0L",
      "1993",
      "1994",
    ],
    visualInspectionNotes:
      "Esquema de control de crucero 1993-1994 con anotaciones manuscritas a rotulador sobre STOPLIGHT SWITCH, STOP FUSE 20A y BRAKE SWITCH. Anomalías dense_schematic + handwritten_markings, reviewStatus='illegible_or_damaged' y visualFallbackPreserved=true funcionan correctamente. WebP lossless mantiene legibles los colores de cable principales.",
  },
];

/**
 * Load verified visual ground truth for a given page, checking optional external
 * JSON files in `evaluation/ground-truth/<sourceId>/pXXXX.ground-truth.json` first
 * and falling back to built-in directly inspected entries.
 * Returns `null` when no human-verified visual reference exists (never fabricates one).
 */
export async function loadVerifiedGroundTruthForPage(
  repoRoot: string,
  sourceId: string,
  physicalPage: number,
): Promise<VerifiedPageGroundTruth | null> {
  const extPath = path.join(
    repoRoot,
    "evaluation",
    "ground-truth",
    sourceId,
    `p${padPageNumber(physicalPage)}.ground-truth.json`,
  );
  if (fs.existsSync(extPath)) {
    return JSON.parse(await fsp.readFile(extPath, "utf8")) as VerifiedPageGroundTruth;
  }
  const match = BUILTIN_VERIFIED_VISUAL_GROUND_TRUTH.find(
    (entry) => entry.sourceId === sourceId && entry.physicalPage === physicalPage,
  );
  return match ?? null;
}
