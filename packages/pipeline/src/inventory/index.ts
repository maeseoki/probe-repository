import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import YAML from "yaml";
import {
  InventoryManifestSchema,
  SCHEMA_VERSION,
  SourceRegistrySchema,
  type InventoryManifest,
  type InventorySourceEntry,
  type SourceRecord,
} from "@probe/core";
import {
  sha256File,
  writeFileAtomic,
  writeJsonAtomic,
} from "../adapters/fs-atomic.js";
import { runCommand } from "../adapters/process-runner.js";
import {
  buildToolEnv,
  DEFAULT_REPO_ROOT,
  diagnoseEnvironment,
  resolveNativeBinary,
} from "../adapters/tool-resolver.js";

export interface InventoryOptions {
  repoRoot?: string;
  registryPath?: string;
  outputJsonPath?: string;
  outputMarkdownPath?: string;
  sourceIds?: string[];
}

export interface InventoryRunResult {
  manifest: InventoryManifest;
  outputJsonPath: string;
  outputMarkdownPath: string;
}

type PdfDict = Record<string, unknown>;
type QpdfObjMap = Record<string, { value?: PdfDict; stream?: { dict?: PdfDict } }>;

interface QpdfImageEntry {
  bitspercomponent: number;
  colorspace: string;
  decodeparms?: unknown;
  filter?: string[];
  height: number;
  width: number;
  object: string;
}

interface QpdfPageEntry {
  object: string;
  pageposfrom1: number;
  images?: QpdfImageEntry[];
}

interface QpdfJsonOutput {
  qpdf?: [unknown, QpdfObjMap];
  pages?: QpdfPageEntry[];
}

interface PdfImageListRow {
  page: number;
  width: number;
  height: number;
  xPpi: number;
  yPpi: number;
  sizeBytes: number;
}

interface VerifiedEditorialOverride {
  identity: InventorySourceEntry["identity"];
  printedPageNumberingPattern: string;
  tocPhysicalPages: number[];
  effectiveDpi: string;
  qualityAssessment: string;
  detectedContentTypes: InventorySourceEntry["detectedContentTypes"];
  blankByteThreshold: number | null;
  verifiedAnomalies: InventorySourceEntry["anomalies"];
  pilotSamplePages: InventorySourceEntry["pilotSamplePages"];
  applicabilitySummary: string;
  polarityNotes: string;
}

/**
 * Editorial metadata, structural observations, and curated pilot sample pages
 * confirmed via direct visual inspection of rendered PNG pages in
 * `workspace/inspection/<sourceId>/`.
 */
const VERIFIED_OVERRIDES: Record<string, VerifiedEditorialOverride> = {
  "ford-training-es": {
    identity: {
      title:
        "Capacitación Técnica de Postventa — Lanzamiento Nuevo Producto 00/219: Ford Probe 24V",
      edition: "00/219 · CG 7488 E 09/92 (Edición española)",
      publisher:
        "Ford-Werke Aktiengesellschaft (Asistencia Técnica – Programas de Servicio D-P/GZK-T1) / Ford España, S.A.",
      publicationDate: "1992-09",
      scanOrCreationDate: "2018-11-18T17:37:30+01:00",
      languages: ["es"],
      publicationStatus: "private_only",
    },
    printedPageNumberingPattern:
      "Portada y mapa documental sin numerar (p1–p2); numeración arábiga continua 1–56 en p3–p58 (desfase -2), seguida de página desplegable izquierda sin numerar en p59 (Explicación Fig. 60) que desplaza la numeración a 57–95 en p60–p98 (desfase -3); colofón legal sin numerar en p99.",
    tocPhysicalPages: [],
    effectiveDpi:
      "~143–200 DPI efectivos (imágenes JPEG RGB de 1179x1622 px incrustadas en A4 con márgenes blancos externos del escaneado; 200x200 ppi declarados sobre el área de imagen)",
    qualityAssessment:
      "Buena legibilidad general en texto impreso a una columna y tablas; papel amarillento con perforaciones de archivador y ligeras sombras de encuadernación. La microtipografía de esquemas eléctricos densos (p60, Fig. 60) está cerca del límite de nitidez por la compresión JPEG a 1179x1622 px.",
    detectedContentTypes: {
      hasTables: true,
      hasPhotographs: false,
      hasMechanicalDiagrams: true,
      hasElectricalSchematics: true,
    },
    blankByteThreshold: null,
    verifiedAnomalies: [
      {
        page: 1,
        kind: "other",
        details:
          "El nombre de archivo dice 'ford probe 24', pero la portada oficial impresa corresponde a 'Ford Probe 24V' (código CG 7488 E 09/92, folleto 00/219, lanzamiento europeo mediados de 1993).",
      },
      {
        page: 4,
        kind: "other",
        details:
          "Errata tipográfica en el original impreso ('Dimesiones del vehículo'); también presenta discrepancia en par de apriete de ruedas en p5 (88–118 Nm frente a 89–117 Nm en ford-workshop-es p544).",
      },
      {
        page: 9,
        kind: "empty_font_layer",
        details:
          "Primera de 14 páginas (9, 11, 13, 15, 16, 21, 45, 47, 49, 50, 51, 52, 72, 99) con recurso /Font y StructTreeRoot procedentes de Microsoft Word 2010 pero 0 caracteres extraíbles con pdftotext.",
      },
      {
        page: 59,
        kind: "other",
        details:
          "Página izquierda de desplegable sin número impreso ('Explicación de la Fig. 60') que desplaza la correlación página física → página impresa de -2 a -3 a partir de p60 (impresa 57).",
      },
      {
        page: 60,
        kind: "dense_schematic",
        details:
          "Diagrama completo del circuito de control del motor PCM (Fig. 60, pines 1A–3Z) en desplegable escaneado con bordes de portada visibles a la izquierda y etiquetas de pines muy pequeñas (~6–8 px de altura).",
      },
    ],
    pilotSamplePages: [
      {
        page: 1,
        printedPage: "cover",
        categories: ["cover"],
        rationale:
          "Portada oficial en color (CG 7488 E 09/92, 00/219, Ford Probe 24V) con metadatos editoriales reales.",
      },
      {
        page: 2,
        printedPage: "unnumbered",
        categories: ["diagram", "document_map"],
        rationale:
          "Esquema de jerarquía documental oficial de los 5 manuales europeos del Probe 24V.",
      },
      {
        page: 3,
        printedPage: "1",
        categories: ["prose", "applicability_notice"],
        rationale:
          "Prólogo con aplicabilidad exacta (introducción mediados 1993, mercado europeo, identificador VIN 1FD).",
      },
      {
        page: 4,
        printedPage: "2",
        categories: ["specification_table"],
        rationale:
          "Tabla de dimensiones del vehículo en mm; prueba extracción tabular simple con bordes completos.",
      },
      {
        page: 5,
        printedPage: "3",
        categories: ["specification_table", "torque_value"],
        rationale:
          "Especificaciones de neumáticos, presiones y par de apriete de ruedas (88–118 Nm, contraste multi-fuente).",
      },
      {
        page: 7,
        printedPage: "5",
        categories: ["mechanical_diagram", "identification"],
        rationale:
          "Diagrama de decodificación del VIN europeo (1FD C T22 B 9 P 5 100001) con líneas guía.",
      },
      {
        page: 12,
        printedPage: "10",
        categories: ["mechanical_diagram", "numbered_legend"],
        rationale:
          "Ilustración técnica de servodirección (Fig. 4) con 8 cotas numeradas y leyenda bicolumna.",
      },
      {
        page: 22,
        printedPage: "20",
        categories: ["mechanical_diagram", "largest_stream"],
        rationale:
          "Vista en perspectiva del motor V6 24V 2,5L (Fig. 15); mayor stream JPEG del manual (261 KiB).",
      },
      {
        page: 39,
        printedPage: "37",
        categories: ["mechanical_diagram", "ignition_pinout"],
        rationale:
          "Ubicación y despiece del distribuidor (Fig. 39–40) con asignación de cables A–F a cilindros 1–6.",
      },
      {
        page: 45,
        printedPage: "43",
        categories: ["empty_font_layer", "exploded_view"],
        rationale:
          "Vista explosionada del sistema de escape (Fig. 48) y muestra de página con capa /Font vacía de Word.",
      },
      {
        page: 55,
        printedPage: "53",
        categories: ["pinout_connector", "electrical_schematic"],
        rationale:
          "Diagrama de conector y circuito interno del sensor TPS con interruptor de ralentí (Fig. 58).",
      },
      {
        page: 60,
        printedPage: "57",
        categories: ["electrical_schematic", "dense_schematic"],
        rationale:
          "Esquema eléctrico completo de control de motor PCM (Fig. 60, pines 1A–3Z); caso límite para OCR/render.",
      },
      {
        page: 65,
        printedPage: "62",
        categories: ["obd1_diagnostics", "diagnostic_procedure", "pinout_connector"],
        rationale:
          "Procedimiento con probador STAR y asignación de terminales del conector DLC (VPWR, PCM STI/STO, ABS, SML, GND).",
      },
      {
        page: 89,
        printedPage: "86",
        categories: ["specification_table", "maintenance"],
        rationale:
          "Tabla densa de 3 columnas con especificaciones Ford de lubricantes y refrigerantes (ESE-M2C153-E, MERCON).",
      },
      {
        page: 99,
        printedPage: "legal_colophon",
        categories: ["legal_colophon", "empty_font_layer", "smallest_stream"],
        rationale:
          "Página legal final (© 1992 Ford-Werke AG / Ford España S.A.), capa /Font vacía y stream pequeño (99 KiB).",
      },
    ],
    applicabilitySummary:
      "Ford Probe 2G 24V (2.5L DOHC V6 KL-DE, transmisión manual M5, MY 1993 / lanzamiento mediados 1993, exclusivo mercado europeo WMI 1FD).",
    polarityNotes: "JPEG RGB de 8 bits estándar; fondo crema/blanco y tinta negra.",
  },

  "ford-workshop-es": {
    identity: {
      title: "Manual de taller Probe",
      edition: "12/93 · Código de pedido CG 1577/ES (© Marzo 1993)",
      publisher:
        "Ford Motor Company Limited (Technical Service and Publications, Brentwood, Essex, UK; producción Herrmann and Kraemer GmbH & Co KG, Alemania)",
      publicationDate: "1993-12",
      scanOrCreationDate: "2019-07-31T10:32:01+02:00",
      languages: ["es"],
      publicationStatus: "private_only",
    },
    printedPageNumberingPattern:
      "Portada/Índice/Legal/Intro sin código de sección (p1–p10); cuerpo jerárquico `GG-SS[L]-P` (Grupo 00–18 omitiendo 16, Sección con sufijo A=2,0L / B=2,5L o volante izq./der., Página interna); Glosario numerado 1–6 (p1472–p1477) e Índice alfabético numerado 1–16 (p1478–p1493). Grupos 00–11 llevan pie `12/93 | Probe | GG-SS-P`; Grupos 12–18 llevan cabecera `GG-SS-P` y pie `Manual de taller del Probe`.",
    tocPhysicalPages: [1, 2, 3, 1478, 1479, 1480, 1481, 1482, 1483, 1484, 1485, 1486, 1487, 1488, 1489, 1490, 1491, 1492, 1493],
    effectiveDpi:
      "600x600 DPI reales nativos (1-bit CCITTFaxDecode 4968x7016 px en hoja A4 595.32x841.92 pt)",
    qualityAssessment:
      "Excelente nitidez tipográfica y de dibujo técnico lineal gracias al escaneo nativo a 600 DPI 1-bit en RICOH Aficio MP C3002. Contiene reversos completamente en blanco procedentes de escaneo dúplex (~51–58 KiB, solo perforaciones de archivador) y leve moteado/traspaso binarizado en las últimas páginas del índice alfabético (p1490–p1493).",
    detectedContentTypes: {
      hasTables: true,
      hasPhotographs: false,
      hasMechanicalDiagrams: true,
      hasElectricalSchematics: true,
    },
    blankByteThreshold: 58000,
    verifiedAnomalies: [
      {
        page: 1,
        kind: "other",
        details:
          "Polaridad CCITTFaxDecode verificada en p1, p2 y p59: tanto `pdfimages -png` como `pdftoppm` producen fondo blanco (~92% píxeles claros) y trazo negro (~8% píxeles oscuros); no requiere inversión.",
      },
      {
        page: 5,
        kind: "blank_or_divider",
        details:
          "Reverso en blanco escaneado en dúplex (solo perforaciones de archivador y borde fino); patrón repetido en decenas de páginas con stream < 58 KiB (p5, p7, p9, p11, p17, p21, p89, etc.).",
      },
      {
        page: 10,
        kind: "other",
        details:
          "El manual omite intencionalmente el Grupo 16 y deriva el diagnóstico de gestión del motor al manual separado 'Manual de pruebas de sistemas de vehículos del Probe'.",
      },
      {
        page: 1122,
        kind: "other",
        details:
          "Cambio de maquetación entre grupos: los grupos 12–18 ubican el código `GG-SS-P` en la cabecera superior (en ambos extremos) en lugar del pie de página con fecha `12/93`.",
      },
      {
        page: 1492,
        kind: "damaged_or_illegible",
        details:
          "Páginas finales del índice alfabético (p1490–p1493) presentan moteado y traspaso de texto del reverso tras binarización 1-bit, afectando la limpieza de líneas de puntos guía.",
      },
    ],
    pilotSamplePages: [
      {
        page: 1,
        printedPage: "cover",
        categories: ["cover", "toc_overview"],
        rationale:
          "Portada oficial con tabla maestra de Grupos 00–18 y verificación directa de polaridad CCITTFaxDecode.",
      },
      {
        page: 2,
        printedPage: "toc-1",
        categories: ["toc", "multi_column_text"],
        rationale:
          "Índice general (Grupos 00–09) con separación explícita de motores 2,0L (A) y 2,5L (B).",
      },
      {
        page: 4,
        printedPage: "legal",
        categories: ["legal_colophon"],
        rationale:
          "Colofón legal oficial (Ford Motor Company Limited, © Marzo 1993, CG 1577/ES, revisión 12/93).",
      },
      {
        page: 5,
        printedPage: "blank",
        categories: ["blank_or_divider"],
        rationale:
          "Página en blanco de reverso dúplex (~51–53 KiB) para calibrar detector automático de blancos.",
      },
      {
        page: 10,
        printedPage: "intro",
        categories: ["structure_reference"],
        rationale:
          "Página 'Cómo utilizar este manual' que define oficialmente el esquema de numeración GG-SS[L]-P.",
      },
      {
        page: 59,
        printedPage: "01-00-12",
        categories: ["multi_column_text", "largest_stream", "procedures"],
        rationale:
          "Texto denso a dos columnas con listas anidadas; página con mayor stream CCITT del PDF (553 KiB).",
      },
      {
        page: 390,
        printedPage: "03-01A-37",
        categories: ["mechanical_diagram", "procedures", "engine_2_0l"],
        rationale:
          "Motor 2,0L: diagrama de soportes de motor (EA21572-A) y procedimiento de desmontaje con avisos.",
      },
      {
        page: 485,
        printedPage: "03-01B-40",
        categories: ["mechanical_diagram", "torque_sequence", "engine_2_5l"],
        rationale:
          "Motor 2,5L: 4 diagramas de volante/embrague con orden numerado de apriete y pares (61–67 Nm).",
      },
      {
        page: 515,
        printedPage: "03-01B-72",
        categories: ["mechanical_diagram", "timing_belt", "engine_2_5l"],
        rationale:
          "Motor 2,5L: calado y montaje de correa de distribución (5 figuras técnicas con cotas en español).",
      },
      {
        page: 544,
        printedPage: "03-01B-101",
        categories: ["torque_table", "specification_table", "engine_2_5l"],
        rationale:
          "Tabla maestra de pares de apriete del Motor 2,5L en Nm a doble bloque con notas al pie.",
      },
      {
        page: 649,
        printedPage: "03-05A-6",
        categories: ["mechanical_diagram", "multi_column_text", "engine_2_0l"],
        rationale:
          "Correas de transmisión 2,0L: diagnóstico de desgaste (A20165-A, A20166-A) y prosa técnica densa.",
      },
      {
        page: 1350,
        printedPage: "17-01-19",
        categories: ["diagnostic_procedure", "diagnostic_table"],
        rationale:
          "Alumbrado exterior: cuadros de inspección visual y diagnóstico de faros con saltos a pruebas HL.",
      },
      {
        page: 1450,
        printedPage: "17-02B-9",
        categories: ["diagnostic_procedure", "pinpoint_test", "electrical_table"],
        rationale:
          "Pruebas entre terminales IE14–IE17 en tabla de 3 columnas con colores de cable y valores en ohmios.",
      },
      {
        page: 1465,
        printedPage: "18-01-6",
        categories: ["fuse_box", "electrical_diagram", "specification_table"],
        rationale:
          "Caja de fusibles interior: diagramas de disposición (PA19782-A, PA19487-C) y tabla de 15 fusibles.",
      },
      {
        page: 1492,
        printedPage: "Indice-15",
        categories: ["index", "speckle_noise", "low_quality_scan"],
        rationale:
          "Índice alfabético final con ruido de binarización y traspaso para evaluar limpieza previa a OCR.",
      },
    ],
    applicabilitySummary:
      "Ford Probe 2G vendidos en Europa (edición 12/93), motores 2.0L DOHC 16V (FS) y 2.5L DOHC 24V V6 (KL-DE), transmisión manual (07-03), volante a izquierda (LHD) y derecha (RHD).",
    polarityNotes:
      "1-bit CCITTFaxDecode (/DeviceGray, sin /BlackIs1 invertido). Confirmado visual y estadísticamente: ~92% blanco / ~8% negro tanto con `pdfimages -png` como con `pdftoppm`.",
  },

  haynes: {
    identity: {
      title:
        "Mazda 626 & MX-6 / Ford Probe 1993 thru 2001 — Haynes Automotive Repair Manual (No. 61042)",
      edition: "Manual No. 61042 (código 7E4 - 61042); página legal 0-2 omitida en escaneo",
      publisher:
        "Haynes Publishing Group (Sparkford, Somerset, UK) / Haynes North America, Inc. (Newbury Park, CA, USA)",
      publicationDate: "unknown (cobertura hasta MY 2001; edición >= 2001, pág. legal 0-2 ausente)",
      scanOrCreationDate: "2010-04-22T17:39:28+02:00",
      languages: ["en"],
      publicationStatus: "private_only",
    },
    printedPageNumberingPattern:
      "Portada y portadilla sin numerar (p1–p2; página legal 0-2 omitida en escaneo); secciones por capítulo `<Cap>[Parte]-<Pág>` (`0-3` a `0-27`, `1-1`..`1-30`, `2A-1`..`2A-16`, `2B-1`..`2B-18`, `2C-1`.., `3-1`..`12-78`), índice alfabético `IND-1`..`IND-7` (p336–p342) y contraportada interior de bujías en p343.",
    tocPhysicalPages: [3, 336, 337, 338, 339, 340, 341, 342],
    effectiveDpi:
      "~140–145 DPI efectivos sobre formato impreso US (~8.5x11 in, imágenes JPEG ~1180x1555 px); MediaBox sintético 1200x1600 pt a 72 ppi nominales",
    qualityAssessment:
      "Calidad media-baja con papel fino de periódico (traspaso/bleed-through visible), ligero sombreado en márgenes interiores, fotografías en medio tono con ruido JPEG, páginas finales de capítulo recortadas verticalmente y al menos un esquema eléctrico con anotaciones manuscritas a rotulador (p320). Microtexto de esquemas eléctricos (p298, p330) al límite para OCR automático.",
    detectedContentTypes: {
      hasTables: true,
      hasPhotographs: true,
      hasMechanicalDiagrams: true,
      hasElectricalSchematics: true,
    },
    blankByteThreshold: null,
    verifiedAnomalies: [
      {
        page: 1,
        kind: "synthetic_mediabox",
        details:
          "Las 343 páginas usan un MediaBox sintético de 1200x1600 pt (72 ppi nominales) generado por 'PDFArea Image to PDF Converter Free'; además la portada incluye marca de agua web 'www.clubprobe.mforos.com'.",
      },
      {
        page: 2,
        kind: "other",
        details:
          "La página legal/copyright impresa `0-2` fue omitida al escanear: p2 es la portadilla (`0-1`) y p3 salta directamente a `0-3` (Contents), impidiendo leer ISBN y año exacto de copyright.",
      },
      {
        page: 27,
        kind: "low_resolution",
        details:
          "Página final de capítulo recortada a altura parcial (1153x493 px) sobre MediaBox 1200x1600 pt; mismo patrón en p132 (1183x409 px), p172 (1167x793 px), p201 (1180x843 px) y p178 (1160x995 px).",
      },
      {
        page: 132,
        kind: "other",
        details:
          "Página más pequeña del manual (1183x409 px, 81 KiB), recorte parcial de final de Capítulo 3 (`3-18`) alineado en el tercio inferior del lienzo PDF.",
      },
      {
        page: 298,
        kind: "dense_schematic",
        details:
          "Esquema eléctrico muy denso (`12-42`, Engine control system 1998+ V6) a ~140 DPI efectivos con etiquetas de cableado de ~7 px.",
      },
      {
        page: 320,
        kind: "damaged_or_illegible",
        details:
          "Esquema eléctrico (`12-64`, Cruise control 1993–1994) con círculos y trazos manuscritos a rotulador superpuestos sobre líneas y etiquetas de cable.",
      },
    ],
    pilotSamplePages: [
      {
        page: 1,
        printedPage: "cover",
        categories: ["cover", "watermark"],
        rationale:
          "Portada oficial Haynes No. 61042 (Mazda 626 & MX-6 / Ford Probe 1993–2001) con marca de agua de escaneo.",
      },
      {
        page: 2,
        printedPage: "0-1",
        categories: ["title_page", "editorial_metadata"],
        rationale:
          "Portadilla con autores, editoriales UK/USA, código 7E4-61042 y modelos cubiertos (Probe 1993–1997).",
      },
      {
        page: 3,
        printedPage: "0-3",
        categories: ["toc", "bleed_through"],
        rationale:
          "Tabla de contenidos maestra (Capítulos 1–12, Wiring diagrams 12-23, Index IND-1) con traspaso de reverso.",
      },
      {
        page: 50,
        printedPage: "1-23",
        categories: ["photograph", "pinout_connector", "multi_column_text"],
        rationale:
          "Puesta a punto de ralentí y encendido: 3 columnas, fotos y diagrama de puente GND–TEN en DLC.",
      },
      {
        page: 63,
        printedPage: "2A-6",
        categories: ["photograph", "multi_column_text", "engine_2_0l"],
        rationale:
          "Motor 2.0L 4 cilindros: 6 fotos paso a paso de distribución combinadas con texto en 3 columnas.",
      },
      {
        page: 74,
        printedPage: "2B-1",
        categories: ["toc_chapter", "specification_table", "mechanical_diagram", "engine_2_5l"],
        rationale:
          "Inicio Capítulo 2B (V6 2.5L): especificaciones generales, orden de encendido y esquema de distribuidor 93–97 vs 98+.",
      },
      {
        page: 75,
        printedPage: "2B-2",
        categories: ["torque_table", "specification_table", "multi_column_text"],
        rationale:
          "Tabla completa de pares de apriete del V6 (Ft-lbs / in-lbs) + tolerancias de bomba de aceite y texto 3 columnas.",
      },
      {
        page: 132,
        printedPage: "3-18",
        categories: ["partial_height_crop", "synthetic_mediabox"],
        rationale:
          "Página recortada verticalmente (1183x409 px, menor stream JPEG 81 KiB) en MediaBox sintético 1200x1600 pt.",
      },
      {
        page: 157,
        printedPage: "6-3",
        categories: ["obd1_diagnostics", "photograph", "pinout_connector"],
        rationale:
          "Procedimiento de lectura de códigos OBD-I (<=1995) con conectores EEC-IV (3 dígitos) y MECS (2 dígitos).",
      },
      {
        page: 158,
        printedPage: "6-4",
        categories: ["obd1_diagnostics", "specification_table"],
        rationale:
          "Tablas completas de códigos DTC OBD-I de 2 dígitos y 3 dígitos con sombreado alterno de filas.",
      },
      {
        page: 212,
        printedPage: "9-11",
        categories: ["photograph", "largest_stream", "multi_column_text"],
        rationale:
          "Página de mayor stream JPEG (585 KiB) con 7 fotos en medio tono de frenos traseros y texto en 3 columnas.",
      },
      {
        page: 298,
        printedPage: "12-42",
        categories: ["electrical_schematic", "dense_schematic"],
        rationale:
          "Esquema eléctrico denso de gestión de motor V6 (1998+) con microetiquetas de cables y conectores.",
      },
      {
        page: 320,
        printedPage: "12-64",
        categories: ["electrical_schematic", "handwritten_annotation", "low_quality_scan"],
        rationale:
          "Esquema eléctrico de control de crucero (1993–1994) con anotaciones manuscritas superpuestas.",
      },
      {
        page: 330,
        printedPage: "12-74",
        categories: ["electrical_schematic", "dense_schematic"],
        rationale:
          "Esquema eléctrico HVAC 1994–1997 (4 cilindros) de alta densidad para benchmark OCR y fidelidad visual.",
      },
    ],
    applicabilitySummary:
      "Ford Probe 2G (1993–1997), Mazda MX-6 (1993–1997) y Mazda 626 (1993–2001); motores 2.0L I4 y 2.5L V6; transmisión manual 5v y automática 4v; mercado US/North America (unidades imperiales Ft-lbs/in-lbs).",
    polarityNotes: "JPEG RGB de 8 bits estándar; fondo gris papel/blanco y texto oscuro.",
  },
};

function resolveQpdfDict(objMap: QpdfObjMap, val: unknown): PdfDict | undefined {
  if (!val) return undefined;
  if (typeof val === "string") {
    const entry = objMap[`obj:${val}`];
    return entry?.value ?? entry?.stream?.dict;
  }
  if (typeof val === "object" && !Array.isArray(val)) {
    return val as PdfDict;
  }
  return undefined;
}

function getInheritedDictValue(
  objMap: QpdfObjMap,
  dict: PdfDict | undefined,
  key: string,
): unknown {
  let cur = dict;
  let guard = 0;
  while (cur && guard < 20) {
    if (key in cur) return cur[key];
    cur = resolveQpdfDict(objMap, cur["/Parent"]);
    guard++;
  }
  return undefined;
}

function parsePdfInfoOutput(stdout: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of stdout.split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    if (key.length > 0) {
      result[key] = val;
    }
  }
  return result;
}

function parseHumanSizeToBytes(sizeStr: string): number {
  const m = sizeStr.match(/^([\d.]+)([BKMGT]?)$/i);
  if (!m) return 0;
  const val = Number.parseFloat(m[1] ?? "0");
  const unit = (m[2] ?? "B").toUpperCase();
  const multipliers: Record<string, number> = {
    B: 1,
    K: 1024,
    M: 1024 * 1024,
    G: 1024 ** 3,
    T: 1024 ** 4,
  };
  return Math.round(val * (multipliers[unit] ?? 1));
}

function parsePdfImagesList(stdout: string): PdfImageListRow[] {
  const rows: PdfImageListRow[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("page ") || trimmed.startsWith("---")) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length < 15) continue;
    const page = Number.parseInt(parts[0] ?? "", 10);
    const width = Number.parseInt(parts[3] ?? "", 10);
    const height = Number.parseInt(parts[4] ?? "", 10);
    const xPpi = Number.parseInt(parts[12] ?? "", 10);
    const yPpi = Number.parseInt(parts[13] ?? "", 10);
    const sizeBytes = parseHumanSizeToBytes(parts[14] ?? "0B");
    if (!Number.isFinite(page)) continue;
    rows.push({ page, width, height, xPpi, yPpi, sizeBytes });
  }
  return rows;
}

function summarizeDimensions(rows: PdfImageListRow[]): string {
  if (rows.length === 0) return "No embedded raster images detected";
  const counts = new Map<string, number>();
  let minW = Number.POSITIVE_INFINITY;
  let maxW = 0;
  let minH = Number.POSITIVE_INFINITY;
  let maxH = 0;
  for (const r of rows) {
    const key = `${r.width}x${r.height}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (r.width < minW) minW = r.width;
    if (r.width > maxW) maxW = r.width;
    if (r.height < minH) minH = r.height;
    if (r.height > maxH) maxH = r.height;
  }
  if (counts.size === 1) {
    const onlyKey = Array.from(counts.keys())[0] ?? "unknown";
    return `Uniform ${onlyKey} px across all ${rows.length} images`;
  }
  const top = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([dim, n]) => `${dim} (${n}p)`)
    .join(", ");
  return `Variable: W ${minW}–${maxW} px, H ${minH}–${maxH} px across ${rows.length} images (top: ${top})`;
}

function summarizeNominalPpi(rows: PdfImageListRow[]): string {
  if (rows.length === 0) return "unknown";
  const counts = new Map<string, number>();
  for (const r of rows) {
    const key = `${r.xPpi}x${r.yPpi} ppi`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  if (counts.size === 1) {
    return Array.from(counts.keys())[0] ?? "unknown";
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([k, n]) => `${k} (${n})`)
    .join(", ");
}

async function inspectSingleSource(
  record: SourceRecord,
  repoRoot: string,
  env: NodeJS.ProcessEnv,
): Promise<InventorySourceEntry> {
  const absPdf = path.resolve(repoRoot, record.relativePath);
  const stat = await fsp.stat(absPdf);
  const sha256 = await sha256File(absPdf);

  const pdfinfoBin = resolveNativeBinary("pdfinfo", repoRoot).path;
  const pdfimagesBin = resolveNativeBinary("pdfimages", repoRoot).path;
  const pdftotextBin = resolveNativeBinary("pdftotext", repoRoot).path;
  const qpdfBin = resolveNativeBinary("qpdf", repoRoot).path;

  if (!pdfinfoBin || !pdfimagesBin || !pdftotextBin || !qpdfBin) {
    throw new Error(
      "Missing required native PDF tools (pdfinfo, pdfimages, pdftotext, qpdf). Run `pnpm bootstrap:tools`.",
    );
  }

  const [infoRes, metaRes, qpdfRes, imagesRes, textRes] = await Promise.all([
    runCommand(pdfinfoBin, [absPdf], { env, timeoutMs: 30000 }),
    runCommand(pdfinfoBin, ["-meta", absPdf], { env, timeoutMs: 30000 }).catch(() => ({
      stdout: "",
      stderr: "",
    })),
    runCommand(
      qpdfBin,
      ["--json", "--json-key=qpdf", "--json-key=pages", "--json-stream-data=none", absPdf],
      { env, timeoutMs: 60000, maxOutputBytes: 128 * 1024 * 1024 },
    ),
    runCommand(pdfimagesBin, ["-list", absPdf], {
      env,
      timeoutMs: 60000,
      maxOutputBytes: 64 * 1024 * 1024,
    }),
    runCommand(pdftotextBin, [absPdf, "-"], {
      env,
      timeoutMs: 60000,
      maxOutputBytes: 64 * 1024 * 1024,
    }),
  ]);

  const pdfInfoMetadata = parsePdfInfoOutput(infoRes.stdout);
  const pdfVersion = pdfInfoMetadata["PDF version"] ?? record.pdfVersion;
  const parsedPageCount = Number.parseInt(pdfInfoMetadata["Pages"] ?? String(record.pageCount), 10);
  const pageCount = Number.isFinite(parsedPageCount) ? parsedPageCount : record.pageCount;

  const qJson = JSON.parse(qpdfRes.stdout) as QpdfJsonOutput;
  const objMap = qJson.qpdf?.[1] ?? {};
  const trailer = objMap["trailer"]?.value ?? {};
  const rootDict = resolveQpdfDict(objMap, trailer["/Root"]) ?? {};

  const hasOutlines = "/Outlines" in rootDict;
  const hasPageLabels = "/PageLabels" in rootDict;
  const hasStructTreeRoot = "/StructTreeRoot" in rootDict;
  const hasXmpMetadata = metaRes.stdout.trim().length > 0 || "/Metadata" in rootDict;

  const mediaBoxDistribution: Record<string, number> = {};
  const rotations: Record<string, number> = {};
  const streamFilters: Record<string, number> = {};
  const colorSpaces: Record<string, number> = {};
  const pagesWithFontResource = new Set<number>();
  const pagesWithImages = new Set<number>();

  const qPages = qJson.pages ?? [];
  for (let i = 0; i < qPages.length; i++) {
    const p = qPages[i];
    if (!p) continue;
    const physicalPage = i + 1;
    const pDict = resolveQpdfDict(objMap, p.object);

    const mb = getInheritedDictValue(objMap, pDict, "/MediaBox");
    if (Array.isArray(mb) && mb.length === 4) {
      const w = Math.round((Number(mb[2]) - Number(mb[0])) * 100) / 100;
      const h = Math.round((Number(mb[3]) - Number(mb[1])) * 100) / 100;
      const mbKey = `${w} x ${h} pt`;
      mediaBoxDistribution[mbKey] = (mediaBoxDistribution[mbKey] ?? 0) + 1;
    } else {
      mediaBoxDistribution["unknown"] = (mediaBoxDistribution["unknown"] ?? 0) + 1;
    }

    const rot = getInheritedDictValue(objMap, pDict, "/Rotate");
    const rotKey = rot !== undefined ? String(rot) : "0";
    rotations[rotKey] = (rotations[rotKey] ?? 0) + 1;

    const resources = resolveQpdfDict(objMap, getInheritedDictValue(objMap, pDict, "/Resources"));
    if (resources && "/Font" in resources) {
      const fontDict = resolveQpdfDict(objMap, resources["/Font"]);
      if (fontDict && Object.keys(fontDict).length > 0) {
        pagesWithFontResource.add(physicalPage);
      }
    }

    if (p.images && p.images.length > 0) {
      pagesWithImages.add(physicalPage);
      for (const img of p.images) {
        const filterKey =
          Array.isArray(img.filter) && img.filter.length > 0
            ? img.filter.join("+")
            : "uncompressed";
        streamFilters[filterKey] = (streamFilters[filterKey] ?? 0) + 1;
        const csKey = `${img.colorspace} (${img.bitspercomponent}-bit)`;
        colorSpaces[csKey] = (colorSpaces[csKey] ?? 0) + 1;
      }
    }
  }

  const txtPages = textRes.stdout.split("\f");
  let digitalTextPages = 0;
  let emptyFontLayerPages = 0;
  let scannedImageOnlyPages = 0;
  let mixedPages = 0;

  for (let p = 1; p <= pageCount; p++) {
    const text = (txtPages[p - 1] ?? "").trim();
    const hasFont = pagesWithFontResource.has(p);
    const hasImg = pagesWithImages.has(p);
    if (text.length > 0 && hasImg) {
      mixedPages++;
    } else if (text.length > 0) {
      digitalTextPages++;
    } else if (hasFont) {
      emptyFontLayerPages++;
    } else if (hasImg) {
      scannedImageOnlyPages++;
    }
  }

  const imageRows = parsePdfImagesList(imagesRes.stdout);
  const bytesByPage = new Map<number, number>();
  for (const r of imageRows) {
    bytesByPage.set(r.page, (bytesByPage.get(r.page) ?? 0) + r.sizeBytes);
  }

  const override = VERIFIED_OVERRIDES[record.sourceId];
  const blankOrDividerCandidates: number[] = [];
  if (override?.blankByteThreshold !== null && override?.blankByteThreshold !== undefined) {
    for (let p = 1; p <= pageCount; p++) {
      const b = bytesByPage.get(p) ?? 0;
      if (b > 0 && b < override.blankByteThreshold) {
        blankOrDividerCandidates.push(p);
      }
    }
  }

  const entry: InventorySourceEntry = {
    sourceId: record.sourceId,
    originalFilename: record.originalFilename,
    relativePath: record.relativePath,
    sha256,
    sizeBytes: stat.size,
    pageCount,
    pdfVersion,
    pdfInfoMetadata,
    identity: override?.identity ?? {
      title: record.title,
      edition: record.edition,
      publisher: record.publisher,
      publicationDate: record.publicationDate,
      scanOrCreationDate: record.scanOrCreationDate,
      languages: record.languages,
      publicationStatus: record.publicationStatus,
    },
    structure: {
      hasOutlines,
      hasPageLabels,
      hasStructTreeRoot,
      hasXmpMetadata,
      printedPageNumberingPattern:
        override?.printedPageNumberingPattern ?? "unknown (pending visual verification)",
      tocPhysicalPages: override?.tocPhysicalPages ?? [],
    },
    contentDistribution: {
      digitalTextPages,
      emptyFontLayerPages,
      priorOcrPages: 0,
      scannedImageOnlyPages,
      mixedPages,
      blankOrDividerCandidates,
    },
    imaging: {
      mediaBoxDistribution,
      rotations,
      streamFilters,
      colorSpaces,
      nominalDpi: summarizeNominalPpi(imageRows),
      effectiveDpi: override?.effectiveDpi ?? summarizeNominalPpi(imageRows),
      pixelDimensionsSummary: summarizeDimensions(imageRows),
      qualityAssessment:
        override?.qualityAssessment ?? "Pending detailed visual quality evaluation.",
    },
    detectedContentTypes: override?.detectedContentTypes ?? {
      hasTables: false,
      hasPhotographs: false,
      hasMechanicalDiagrams: false,
      hasElectricalSchematics: false,
    },
    anomalies: override?.verifiedAnomalies ?? [],
    pilotSamplePages: override?.pilotSamplePages ?? [],
  };

  return entry;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MiB (${bytes.toLocaleString("en-US")} B)`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(1)} KiB (${bytes.toLocaleString("en-US")} B)`;
  }
  return `${bytes} B`;
}

export function renderInventoryMarkdown(manifest: InventoryManifest): string {
  const lines: string[] = [];
  lines.push("# Inventario Documental y Análisis Estructural de Fuentes PDF");
  lines.push("");
  lines.push(`- **Schema Version**: \`${manifest.schemaVersion}\``);
  lines.push(`- **Generado**: \`${manifest.generatedAt}\``);
  lines.push(
    `- **Entorno**: \`${manifest.environment.os}\` · Node \`${manifest.environment.nodeVersion}\``,
  );
  lines.push(
    `- **Herramientas verificadas**: ${manifest.environment.toolsChecked.map((t) => `\`${t}\``).join(", ")}`,
  );
  lines.push("");

  lines.push("## 1. Resumen Ejecutivo de las 3 Fuentes");
  lines.push("");
  lines.push(
    "| Source ID | Título impreso verificado | Edición / Fecha real | Páginas | Tamaño | Imagen / DPI | Texto digital / OCR previo | Páginas piloto |",
  );
  lines.push("| :--- | :--- | :--- | ---: | ---: | :--- | :--- | ---: |");

  for (const s of manifest.sources) {
    const imgSummary = `${Object.keys(s.imaging.streamFilters).join(", ")} · ${s.imaging.nominalDpi}`;
    const textSummary = `0 digital, ${s.contentDistribution.emptyFontLayerPages} \`/Font\` vacías, ${s.contentDistribution.scannedImageOnlyPages} imagen`;
    lines.push(
      `| \`${s.sourceId}\` | ${s.identity.title} | ${s.identity.edition} (${s.identity.publicationDate}) | ${s.pageCount} | ${formatBytes(s.sizeBytes)} | ${imgSummary} | ${textSummary} | ${s.pilotSamplePages.length} |`,
    );
  }
  lines.push("");

  lines.push("## 2. Descubrimientos Editoriales y Aplicabilidad Verificada Visualmente");
  lines.push("");
  for (const s of manifest.sources) {
    const override = VERIFIED_OVERRIDES[s.sourceId];
    lines.push(`### \`${s.sourceId}\` — ${s.identity.title}`);
    lines.push("");
    lines.push(`- **Archivo original**: \`${s.relativePath}\``);
    lines.push(`- **SHA-256**: \`${s.sha256}\``);
    lines.push(`- **Tamaño / Páginas / Versión PDF**: ${formatBytes(s.sizeBytes)} · ${s.pageCount} págs · PDF ${s.pdfVersion}`);
    lines.push(`- **Editorial verificada**: ${s.identity.publisher}`);
    lines.push(`- **Edición / Código**: ${s.identity.edition}`);
    lines.push(`- **Fecha de publicación impresa**: ${s.identity.publicationDate} (fecha de escaneo/creación PDF: \`${s.identity.scanOrCreationDate}\`)`);
    lines.push(`- **Idioma(s) / Estado de publicación**: \`${s.identity.languages.join(", ")}\` · \`${s.identity.publicationStatus}\``);
    if (override) {
      lines.push(`- **Aplicabilidad exacta verificada**: ${override.applicabilitySummary}`);
      lines.push(`- **Polaridad y espacio de color**: ${override.polarityNotes}`);
    }
    lines.push("");

    lines.push("#### Estructura y Paginación");
    lines.push(
      `- **Outlines (marcadores)**: \`${s.structure.hasOutlines}\` · **PageLabels**: \`${s.structure.hasPageLabels}\` · **StructTreeRoot**: \`${s.structure.hasStructTreeRoot}\` · **XMP Metadata**: \`${s.structure.hasXmpMetadata}\``,
    );
    lines.push(`- **Patrón de paginación impresa vs física**: ${s.structure.printedPageNumberingPattern}`);
    lines.push(
      `- **Páginas físicas con TOC/Índices**: ${
        s.structure.tocPhysicalPages.length > 0
          ? s.structure.tocPhysicalPages.join(", ")
          : "Ninguna (sin tabla de contenidos impresa)"
      }`,
    );
    lines.push(
      `- **Distribución de contenido**: ${s.contentDistribution.digitalTextPages} texto digital, ${s.contentDistribution.emptyFontLayerPages} capa \`/Font\` vacía, ${s.contentDistribution.priorOcrPages} OCR previo, ${s.contentDistribution.scannedImageOnlyPages} solo imagen, ${s.contentDistribution.mixedPages} mixtas; ${s.contentDistribution.blankOrDividerCandidates.length} candidatas a blanco/separador${
        s.contentDistribution.blankOrDividerCandidates.length > 0
          ? ` (primeras: ${s.contentDistribution.blankOrDividerCandidates.slice(0, 15).join(", ")}${s.contentDistribution.blankOrDividerCandidates.length > 15 ? ", ..." : ""})`
          : ""
      }.`,
    );
    lines.push("");

    lines.push("#### Imagen, Geometría y Tipos de Contenido");
    lines.push(
      `- **MediaBox**: ${Object.entries(s.imaging.mediaBoxDistribution).map(([k, v]) => `${k} (${v}p)`).join(", ")}`,
    );
    lines.push(
      `- **Rotaciones**: ${Object.entries(s.imaging.rotations).map(([k, v]) => `${k}° (${v}p)`).join(", ")}`,
    );
    lines.push(
      `- **Filtros de stream**: ${Object.entries(s.imaging.streamFilters).map(([k, v]) => `\`${k}\` (${v})`).join(", ")}`,
    );
    lines.push(
      `- **Espacios de color**: ${Object.entries(s.imaging.colorSpaces).map(([k, v]) => `\`${k}\` (${v})`).join(", ")}`,
    );
    lines.push(`- **Dimensiones en píxeles**: ${s.imaging.pixelDimensionsSummary}`);
    lines.push(`- **DPI nominal / efectivo**: ${s.imaging.nominalDpi} / ${s.imaging.effectiveDpi}`);
    lines.push(`- **Evaluación de calidad**: ${s.imaging.qualityAssessment}`);
    lines.push(
      `- **Tipos visuales detectados**: tablas=\`${s.detectedContentTypes.hasTables}\`, fotografías=\`${s.detectedContentTypes.hasPhotographs}\`, diagramas mecánicos=\`${s.detectedContentTypes.hasMechanicalDiagrams}\`, esquemas/diagramas eléctricos=\`${s.detectedContentTypes.hasElectricalSchematics}\`.`,
    );
    lines.push("");

    if (s.anomalies.length > 0) {
      lines.push("#### Anomalías y Riesgos Detectados");
      for (const a of s.anomalies) {
        lines.push(`- **p${a.page} (\`${a.kind}\`)**: ${a.details}`);
      }
      lines.push("");
    }

    lines.push(`#### Muestra Piloto Seleccionada (${s.pilotSamplePages.length} páginas)`);
    lines.push("");
    lines.push("| Pág. física | Pág. impresa | Categorías | Justificación |");
    lines.push("| ---: | :--- | :--- | :--- |");
    for (const p of s.pilotSamplePages) {
      lines.push(
        `| ${p.page} | \`${p.printedPage}\` | ${p.categories.map((c) => `\`${c}\``).join(", ")} | ${p.rationale} |`,
      );
    }
    lines.push("");
  }

  const totalPilot = manifest.sources.reduce((acc, s) => acc + s.pilotSamplePages.length, 0);
  lines.push("## 3. Resumen de Muestra Piloto Global");
  lines.push("");
  lines.push(
    `Se han seleccionado **${totalPilot} páginas piloto verificadas visualmente** (${manifest.sources
      .map((s) => `\`${s.sourceId}\`: ${s.pilotSamplePages.length}`)
      .join(" + ")}), cubriendo portadas, páginas legales, TOC/índices, texto multi-columna, tablas de especificaciones y pares de apriete, diagramas mecánicos, fotografías en medio tono, esquemas eléctricos densos, pinouts/diagnóstico OBD-I y casos límite (blancos dúplex, capas \`/Font\` vacías, recortes parciales en MediaBox sintético, ruido 1-bit y anotaciones manuscritas).`,
  );
  lines.push("");

  return `${lines.join("\n")}\n`;
}

export async function runInventory(
  options: InventoryOptions = {},
): Promise<InventoryRunResult> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const registryPath =
    options.registryPath ?? path.join(repoRoot, "sources", "registry.yaml");
  const outputJsonPath =
    options.outputJsonPath ?? path.join(repoRoot, "reports", "inventory.json");
  const outputMarkdownPath =
    options.outputMarkdownPath ?? path.join(repoRoot, "reports", "inventory-report.md");

  const registryRaw = await fsp.readFile(registryPath, "utf8");
  const registry = SourceRegistrySchema.parse(YAML.parse(registryRaw));

  const diag = await diagnoseEnvironment(repoRoot);
  const env = buildToolEnv(repoRoot);

  const selectedSources =
    options.sourceIds && options.sourceIds.length > 0
      ? registry.sources.filter((s) => options.sourceIds!.includes(s.sourceId))
      : registry.sources;

  if (selectedSources.length === 0) {
    throw new Error("No matching sources found in sources/registry.yaml");
  }

  const entries: InventorySourceEntry[] = [];
  for (const src of selectedSources) {
    entries.push(await inspectSingleSource(src, repoRoot, env));
  }

  const toolsChecked = Object.values(diag.tools)
    .filter((t) => t.available && t.version)
    .map((t) => t.version as string);

  const rawManifest: InventoryManifest = {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    environment: {
      os: `${os.type()} ${os.release()} (${os.arch()}${diag.isWsl ? ", WSL2" : ""})`,
      nodeVersion: diag.nodeVersion,
      toolsChecked,
    },
    sources: entries,
  };

  const manifest = InventoryManifestSchema.parse(rawManifest);
  const markdown = renderInventoryMarkdown(manifest);

  await writeJsonAtomic(outputJsonPath, manifest);
  await writeFileAtomic(outputMarkdownPath, markdown);

  return {
    manifest,
    outputJsonPath,
    outputMarkdownPath,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  runInventory()
    .then((res) => {
      const totalPilot = res.manifest.sources.reduce(
        (acc, s) => acc + s.pilotSamplePages.length,
        0,
      );
      console.log(
        `Inventory written to ${res.outputJsonPath} and ${res.outputMarkdownPath} (${res.manifest.sources.length} sources, ${totalPilot} pilot pages).`,
      );
    })
    .catch((err: unknown) => {
      console.error(err);
      process.exit(1);
    });
}
