/**
 * OCR Web Worker for screenshot price-axis calibration.
 *
 * Lazy-loaded only on the Screenshot Analysis page so tesseract.js is NOT
 * in the main bundle. Runs entirely in the browser (no server calls).
 *
 * Protocol:
 *   { type: 'OCR', imageUrls: string[] }  -> { type: 'RESULT', words: OCRWord[] }
 *   or { type: 'ERROR', message: string }
 *
 * Strategy:
 *   1. OCR right 25% crop URL first (most charts have price axis on right).
 *   2. If fewer than 4 usable labels, OCR left 25% crop URL and retry.
 *   3. Returns word bounding boxes with vertical centers in original image coords.
 */

type OCRWord = {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Vertical center in pixels (0 = top of image). */
  cy: number;
};

const WHITELIST = '0123456789.,- ';

async function runOcrOnUrl(imageUrl: string): Promise<OCRWord[]> {
  const Tesseract = (await import('tesseract.js')) as typeof import('tesseract.js');

  const worker = await Tesseract.createWorker('eng', 1 as any, {});
  await worker.setParameters({ tessedit_char_whitelist: WHITELIST } as any);

  const result = await worker.recognize(imageUrl, undefined as any);

  await worker.terminate();

  const page: any = result.data ?? {};
  const blocks: any[] = page.blocks ?? [];
  const lines = blocks.flatMap((b: any) => (b.paragraphs ?? []).flatMap((p: any) => p.lines ?? []));

  const words: OCRWord[] = [];
  for (const line of lines) {
    for (const word of line.words ?? []) {
      const text = (word.text ?? '').trim();
      if (!text) continue;
      if (!/\d/.test(text)) continue;
      const bbox = word.bbox ?? { x0: 0, y0: 0, x1: 0, y1: 0 };
      words.push({
        text,
        x0: bbox.x0,
        y0: bbox.y0,
        x1: bbox.x1,
        y1: bbox.y1,
        cy: (bbox.y0 + bbox.y1) / 2,
      });
    }
  }

  return words;
}

self.onmessage = async (event: MessageEvent) => {
  const { type, imageUrls } = event.data ?? {};
  if (type !== 'OCR' || !Array.isArray(imageUrls) || imageUrls.length === 0) return;

  try {
    const allWords: OCRWord[] = [];

    for (const imageUrl of imageUrls) {
      const words = await runOcrOnUrl(imageUrl);
      allWords.push(...words);

      if (allWords.length >= 4) break;
    }

    self.postMessage({ type: 'RESULT', words: allWords });
  } catch (err) {
    self.postMessage({
      type: 'ERROR',
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
