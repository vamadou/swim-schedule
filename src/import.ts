import { extractPages } from './parser/extract';
import { mergeMeets, parsePages } from './parser/parse';
import type { Meet } from './parser/types';

async function loadPdfJs() {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

export interface ImportOutcome {
  /** Meets created or updated, already merged with what was stored. */
  meets: Meet[];
  /** Files in which nothing was recognised. */
  unrecognised: string[];
  errors: { file: string; error: string }[];
}

/** Parses PDF files and merges them, per meet, into the meets already known. */
export async function importFiles(files: File[], existing: Meet[], onProgress?: (file: string) => void): Promise<ImportOutcome> {
  const pdfjs = await loadPdfJs();
  const outcome: ImportOutcome = { meets: [], unrecognised: [], errors: [] };
  const byMeet = new Map<string, Meet[]>();

  for (const file of files) {
    onProgress?.(file.name);
    try {
      const pages = await extractPages(pdfjs, new Uint8Array(await file.arrayBuffer()));
      const meet = parsePages(pages, { fileName: file.name });
      if (meet.events.length === 0) {
        outcome.unrecognised.push(file.name);
        continue;
      }
      if (!byMeet.has(meet.id)) byMeet.set(meet.id, []);
      byMeet.get(meet.id)!.push(meet);
    } catch (error) {
      outcome.errors.push({ file: file.name, error: error instanceof Error ? error.message : String(error) });
    }
  }

  for (const [id, parsed] of byMeet) {
    const stored = existing.find((m) => m.id === id);
    outcome.meets.push(mergeMeets(stored ? [stored, ...parsed] : parsed));
  }
  return outcome;
}
