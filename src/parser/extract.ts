import type { PageText } from './types';

/** Minimal structural view of the pdf.js API, so the same code runs in the browser and in Node. */
interface PdfJs {
  getDocument(src: { data: Uint8Array; [key: string]: unknown }): { promise: Promise<PdfDocument> };
}
interface PdfDocument {
  numPages: number;
  getPage(n: number): Promise<PdfPage>;
  destroy?(): Promise<void>;
}
interface PdfPage {
  getViewport(o: { scale: number }): { width: number; height: number };
  getTextContent(): Promise<{ items: unknown[] }>;
}
interface PdfTextItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

/** Reads every page of a PDF into positioned text runs. */
export async function extractPages(pdfjs: PdfJs, data: Uint8Array): Promise<PageText[]> {
  const doc = await pdfjs.getDocument({ data, useSystemFonts: true }).promise;
  const pages: PageText[] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items = (content.items as PdfTextItem[])
        .filter((it) => typeof it.str === 'string' && it.str.trim() !== '')
        .map((it) => ({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: it.height }));
      pages.push({ width: viewport.width, height: viewport.height, items });
    }
  } finally {
    await doc.destroy?.();
  }
  return pages;
}
