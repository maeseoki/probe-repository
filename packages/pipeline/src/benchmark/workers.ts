import fsp from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import sharp from "sharp";

interface PdfJsImageObj {
  width: number;
  height: number;
  kind: number;
  data?: Uint8ClampedArray | Uint8Array;
}

/**
 * Isolated worker entrypoint executed via `runCommandMeasured` so `/usr/bin/time`
 * records true per-invocation peak resident memory (MaxRSS KB) for JS libraries.
 *
 * Modes:
 *   - pdf-lib-slice <inputPdf> <commaPages1Based> <outputPdf>
 *   - pdfjs-extract <singlePagePdf> <outputPng>
 */
async function runPdfLibSlice(
  inputPdf: string,
  pagesCsv: string,
  outputPdf: string,
): Promise<void> {
  const pageIndices = pagesCsv
    .split(",")
    .map((s) => Number.parseInt(s.trim(), 10) - 1)
    .filter((n) => Number.isInteger(n) && n >= 0);

  const rawBytes = await fsp.readFile(inputPdf);
  const srcDoc = await PDFDocument.load(rawBytes, {
    ignoreEncryption: true,
    updateMetadata: false,
  });
  const outDoc = await PDFDocument.create();
  const copied = await outDoc.copyPages(srcDoc, pageIndices);
  for (const page of copied) {
    outDoc.addPage(page);
  }
  const saved = await outDoc.save();
  await fsp.writeFile(outputPdf, saved);
  console.log(
    JSON.stringify({
      ok: true,
      mode: "pdf-lib-slice",
      inputPages: srcDoc.getPageCount(),
      outputPages: outDoc.getPageCount(),
      outputBytes: saved.byteLength,
    }),
  );
}

async function runPdfJsExtract(singlePagePdf: string, outputPng: string): Promise<void> {
  const bytes = new Uint8Array(await fsp.readFile(singlePagePdf));
  const loadingTask = pdfjsLib.getDocument({
    data: bytes,
    isEvalSupported: false,
    useSystemFonts: true,
    verbosity: 0,
  });
  const doc = await loadingTask.promise;
  try {
    const page = await doc.getPage(1);
    const ops = await page.getOperatorList();
    let imgObj: PdfJsImageObj | null = null;
    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i];
      if (
        fn === pdfjsLib.OPS.paintImageXObject ||
        fn === pdfjsLib.OPS.paintInlineImageXObject
      ) {
        const arg = ops.argsArray[i]?.[0];
        if (typeof arg === "string") {
          imgObj = await new Promise<PdfJsImageObj>((resolve) => {
            page.objs.get(arg, (val: unknown) => resolve(val as PdfJsImageObj));
          });
          break;
        }
      }
    }

    if (!imgObj || !imgObj.data) {
      throw new Error("pdfjs-dist did not find an extractable raster image object on page 1");
    }

    const { width, height, kind, data } = imgObj;
    let rawBuffer: Buffer;
    let channels: 1 | 3 | 4;

    if (kind === 1) {
      // ImageKind.GRAYSCALE_1BPP (packed 1 bit per pixel, MSB first, row-aligned to byte boundary)
      const rowBytes = Math.ceil(width / 8);
      rawBuffer = Buffer.allocUnsafe(width * height);
      for (let y = 0; y < height; y++) {
        const rowOffset = y * rowBytes;
        const dstRow = y * width;
        for (let x = 0; x < width; x++) {
          const b = data[rowOffset + (x >> 3)] ?? 0;
          const bit = (b >> (7 - (x & 7))) & 1;
          rawBuffer[dstRow + x] = bit ? 255 : 0;
        }
      }
      channels = 1;
    } else if (kind === 2) {
      // ImageKind.RGB_24BPP
      rawBuffer = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
      channels = 3;
    } else if (kind === 3) {
      // ImageKind.RGBA_32BPP
      rawBuffer = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
      channels = 4;
    } else {
      throw new Error(`Unsupported pdfjs ImageKind: ${kind}`);
    }

    await sharp(rawBuffer, {
      raw: { width, height, channels },
    })
      .png({ compressionLevel: 6 })
      .toFile(outputPng);

    const stat = await fsp.stat(outputPng);
    console.log(
      JSON.stringify({
        ok: true,
        mode: "pdfjs-extract",
        width,
        height,
        kind,
        channels,
        outputBytes: stat.size,
      }),
    );
  } finally {
    await doc.destroy();
  }
}

async function main(): Promise<void> {
  const mode = process.argv[2];
  if (mode === "pdf-lib-slice") {
    const [, , , inputPdf, pagesCsv, outputPdf] = process.argv;
    if (!inputPdf || !pagesCsv || !outputPdf) {
      throw new Error("Usage: workers.ts pdf-lib-slice <inputPdf> <pagesCsv> <outputPdf>");
    }
    await runPdfLibSlice(inputPdf, pagesCsv, outputPdf);
  } else if (mode === "pdfjs-extract") {
    const [, , , singlePagePdf, outputPng] = process.argv;
    if (!singlePagePdf || !outputPng) {
      throw new Error("Usage: workers.ts pdfjs-extract <singlePagePdf> <outputPng>");
    }
    await runPdfJsExtract(singlePagePdf, outputPng);
  } else {
    throw new Error(`Unknown worker mode: ${String(mode)}`);
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.stack ?? err.message : String(err));
  process.exit(1);
});
