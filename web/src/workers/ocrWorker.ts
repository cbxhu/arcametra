/**
 * OCR Web Worker for screenshot price-axis calibration.
 *
 * Lazy-loaded only on the Screenshot Analysis page so tesseract.js is NOT
 * in the main bundle. Runs entirely in the browser (no server calls).
 *
 * Protocol:
 *   { type: 'OCR', imageData: ImageData }  -> { type: 'RESULT', words: OCRWord[] }
 *   or { type: 'ERROR', message: string }
 *
 * Strategy:
 *   1. Crop right 25% of image (most charts have price axis on right).
 *   2. OCR with digits/.,- whitelist.
 *   3. If fewer than 4 usable labels, crop left 25% and retry.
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

async function runOcr(imageData: ImageData): Promise<OCRWord[]> {
  const Tesseract = (await import('tesseract.js')) as typeof import('tesseract.js');

  const worker = await Tesseract.createWorker('eng', 1 as any, {});
  await worker.setParameters({ tessedit_char_whitelist: WHITELIST } as any);

  const crops: { name: string; imageData: ImageData }[] = [];
  const w = imageData.width;
  const h = imageData.height;

  // Right 25% first (most common axis location).
  const right25 = new ImageData(Math.floor(w * 0.25), h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < right25.width; x++) {
      const srcX = Math.floor(w * 0.75) + x;
      const srcIdx = (y * w + srcX) * 4;
      const dstIdx = (y * right25.width + x) * 4;
      right25.data[dstIdx] = imageData.data[srcIdx];
      right25.data[dstIdx + 1] = imageData.data[srcIdx + 1];
      right25.data[dstIdx + 2] = imageData.data[srcIdx + 2];
      right25.data[dstIdx + 3] = imageData.data[srcIdx + 3];
    }
  }
  crops.push({ name: 'right', imageData: right25 });

  // Left 25% fallback.
  const left25 = new ImageData(Math.floor(w * 0.25), h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < left25.width; x++) {
      const srcIdx = (y * w + x) * 4;
      const dstIdx = (y * left25.width + x) * 4;
      left25.data[dstIdx] = imageData.data[srcIdx];
      left25.data[dstIdx + 1] = imageData.data[srcIdx + 1];
      left25.data[dstIdx + 2] = imageData.data[srcIdx + 2];
      left25.data[dstIdx + 3] = imageData.data[srcIdx + 3];
    }
  }
  crops.push({ name: 'left', imageData: left25 });

  for (const crop of crops) {
    const result = await worker.recognize(crop.imageData as any, undefined as any);

    const page: any = result.data ?? {};
    // Page has blocks -> paragraphs -> lines -> words (tesseract.js v7 structure)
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
          x0: crop.name === 'right' ? Math.floor(w * 0.75) + bbox.x0 : bbox.x0,
          y0: bbox.y0,
          x1: crop.name === 'right' ? Math.floor(w * 0.75) + bbox.x1 : bbox.x1,
          y1: bbox.y1,
          cy: (bbox.y0 + bbox.y1) / 2,
        });
      }
    }

    if (words.length >= 4) {
      await worker.terminate();
      return words;
    }
  }

  await worker.terminate();
  return [];
}

self.onmessage = async (event: MessageEvent) => {
  const { type, imageData } = event.data ?? {};
  if (type !== 'OCR' || !imageData) return;

  try {
    const words = await runOcr(imageData);
    self.postMessage({ type: 'RESULT', words });
  } catch (err) {
    self.postMessage({
      type: 'ERROR',
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
