import type { PageText } from '../src/parser/types';

const CHAR_WIDTH = 5;
const LINE_HEIGHT = 12;

/**
 * Turns a plain-text mock-up of a start list into positioned text, the way pdf.js
 * reports it: every run of text separated by two or more spaces is one cell.
 * A line containing only "---" starts a new page.
 */
export function layout(text: string): PageText[] {
  return text.split(/^---$/m).map((pageText) => {
    const items: PageText['items'] = [];
    pageText.split('\n').forEach((line, row) => {
      for (const m of line.matchAll(/\S+(?: \S+)*/g)) {
        items.push({ str: m[0], x: m.index * CHAR_WIDTH, y: 800 - row * LINE_HEIGHT, w: m[0].length * CHAR_WIDTH, h: 10 });
      }
    });
    return { width: 600, height: 842, items };
  });
}
