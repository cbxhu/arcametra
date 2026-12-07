import { readFile } from 'node:fs/promises';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { env } from '../src/config/env.js';
import { generateContent } from '../src/lib/llm.js';

/**
 * server/scripts/vision-eval.ts
 *
 * Local-only evaluation script: runs the NVIDIA NIM vision model on chart
 * screenshots in a folder you supply, and prints the extracted candle count
 * and min/max price so you can compare with the real chart.
 *
 * Usage:
 *   NVIDIA_API_KEY=<your-key> npx tsx server/scripts/vision-eval.ts /path/to/screenshots
 *
 * Reads every .png/.jpg/.jpeg in the folder, sends each to the vision model,
 * and prints extracted levels per file.
 */

const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'];

function toBase64(buffer: Buffer): string {
  return buffer.toString('base64');
}

async function analyzeImage(filePath: string): Promise<void> {
  const buffer = await readFile(filePath);
  const base64 = toBase64(buffer);
  const mimeType = filePath.endsWith('.png') ? 'image/png' : 'image/jpeg';

  const result = await generateContent({
    requireVision: true,
    timeoutMs: 30_000,
    contents: [{
      parts: [
        {
          text: `Analyze this financial chart screenshot. Extract:
1. The symbol/market (XAUUSD, BTCUSDT, ETHUSDT, or unknown)
2. The approximate timeframe (15m, 1h, 4h, 1d, or unknown)
3. The highest price visible (recentHigh, number or null)
4. The lowest price visible (recentLow, number or null)
5. The current/most recent price (currentPrice, number or null)
6. The overall trend (bullish, bearish, or range)

Respond with ONLY a raw JSON object:
{"symbol":"XAUUSD","timeframe":"15m","recentHigh":2650.50,"recentLow":2600.25,"currentPrice":2640.00,"trend":"bullish"}

If a value cannot be determined, use null.`,
        },
        {
          inlineData: { mimeType, data: base64 },
        },
      ],
    }],
  });

  const text = result.text.trim();
  console.log(`\n=== ${filePath} ===`);
  console.log(`Model: ${result.model}`);
  console.log(`Raw: ${text.slice(0, 300)}${text.length > 300 ? '...' : ''}`);

  // Try to extract key values for quick comparison
  const highMatch = text.match(/recentHigh":?\s*([0-9.]+)/i);
  const lowMatch = text.match(/recentLow":?\s*([0-9.]+)/i);
  const currentMatch = text.match(/currentPrice":?\s*([0-9.]+)/i);
  if (highMatch && lowMatch && currentMatch) {
    console.log(
      `Extracted: high=${highMatch[1]} low=${lowMatch[1]} current=${currentMatch[1]}`,
    );
  }
}

async function main(): Promise<void> {
  const folder = process.argv[2];
  if (!folder) {
    console.error('Usage: npx tsx server/scripts/vision-eval.ts <folder-path>');
    process.exit(1);
  }

  if (!env.nvidiaApiKey) {
    console.error('NVIDIA_API_KEY is not set. Set it and re-run.');
    process.exit(1);
  }

  const files = await readdir(folder);
  const images = files
    .filter((f) => IMAGE_EXTENSIONS.includes(join(f, '').toLowerCase().slice(-4)))
    .sort();

  if (images.length === 0) {
    console.error(`No images found in ${folder}`);
    process.exit(1);
  }

  console.log(`Found ${images.length} image(s) in ${folder}`);

  for (const img of images) {
    await analyzeImage(join(folder, img));
  }

  console.log(`\nDone. Processed ${images.length} image(s).`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
