/**
 * Optional check against real PDFs, which are never committed (personal data).
 * Run with: SAMPLES_DIR=/path/to/pdfs npx vitest run tests/real-samples.test.ts
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractPages } from '../src/parser/extract';
import { parsePages } from '../src/parser/parse';

const dir = process.env.SAMPLES_DIR;

function listPdfs(root: string): string[] {
  return readdirSync(root).flatMap((name) => {
    const path = join(root, name);
    if (statSync(path).isDirectory()) return listPdfs(path);
    return name.toLowerCase().endsWith('.pdf') ? [path] : [];
  });
}

describe.skipIf(!dir)('real samples', () => {
  it('parses every PDF into events with entries', async () => {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    for (const file of listPdfs(dir!).sort()) {
      const data = new Uint8Array(readFileSync(file));
      if (String.fromCharCode(...data.subarray(0, 4)) !== '%PDF') continue;
      const pages = await extractPages(pdfjs, data);
      const meet = parsePages(pages, { fileName: file });
      const heats = meet.events.flatMap((e) => e.heats);
      const entries = heats.flatMap((h) => h.entries);
      console.log(
        `${file.replace(dir!, '')}: "${meet.title}" | ${meet.place} | events=${meet.events.length} heats=${heats.length} entries=${entries.length}` +
          ` noClub=${entries.filter((e) => !e.club).length} noTime=${entries.filter((e) => !e.entryTimeText).length}` +
          ` warnings=${meet.warnings.join(',')}`,
      );
      if (process.env.SAMPLES_VERBOSE) {
        for (const e of meet.events) {
          console.log(`  #${e.number} [${e.title}] age=${e.ageGroup} round=${e.round} ${e.listType} ${e.date} ${e.time} g=${e.gender} d=${e.relayLegs ?? ''}x${e.distance} ${e.stroke} session=${e.session}`);
          for (const h of e.heats) {
            console.log(`    heat ${h.number}/${h.total} ${h.label ?? ''}`);
            for (const x of h.entries.slice(0, Number(process.env.SAMPLES_VERBOSE))) console.log('      ' + JSON.stringify(x));
          }
        }
      }
      expect(meet.events.length).toBeGreaterThan(0);
      expect(entries.length).toBeGreaterThan(0);
    }
  }, 120_000);
});
