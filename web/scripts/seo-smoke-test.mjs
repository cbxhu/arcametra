import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const base = 'http://127.0.0.1:4173';
const routes = [
  ['/', 'Rule-based ICT/SMC chart analysis'],
  ['/about', 'About Arcametra'],
  ['/contact', 'Contact Arcametra'],
  ['/privacy', 'Arcametra Privacy Policy'],
  ['/terms', 'Arcametra Terms of Service'],
  ['/refund-policy', 'Arcametra Refund Policy'],
  ['/learn/ict-smc-basics', 'ICT/SMC Basics'],
  ['/learn/how-arcametra-analyses', 'How Arcametra Analyses Markets'],
];

const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
let browser;
try {
  let ready = false;
  for (let i = 0; i < 40; i++) {
    try {
      const response = await fetch(base);
      if (response.ok) { ready = true; break; }
    } catch {}
    await delay(500);
  }
  if (!ready) throw new Error('Vite preview server did not become ready');

  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const failures = [];
  page.on('pageerror', error => failures.push(error.message));

  for (const [route, expectedHeading] of routes) {
    const response = await page.goto(base + route, { waitUntil: 'networkidle' });
    if (!response?.ok()) throw new Error(`${route}: HTTP ${response?.status() ?? 'no response'}`);
    const title = await page.title();
    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
    const h1 = (await page.locator('h1').first().textContent())?.trim();
    const bodyText = (await page.locator('body').innerText()).trim();
    if (!title) throw new Error(`${route}: missing title`);
    if (!canonical || !canonical.startsWith('https://arcametra.vercel.app/')) {
      throw new Error(`${route}: invalid canonical (${canonical})`);
    }
    if (!h1?.includes(expectedHeading)) {
      throw new Error(`${route}: expected H1 containing "${expectedHeading}", got "${h1}"`);
    }
    if (bodyText.length < 180) throw new Error(`${route}: insufficient crawlable body text`);
    if (await page.locator('meta[name="robots"][content*="noindex"]').count()) {
      throw new Error(`${route}: public page unexpectedly marked noindex`);
    }
    console.log(`PASS ${route} | ${title} | ${bodyText.length} chars`);
  }

  if (failures.length) throw new Error('Browser errors: ' + failures.join(' | '));
  console.log('All 8 SEO route smoke tests passed.');
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
