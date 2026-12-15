import { test, describe } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';

const PAGES_DIR = 'src/pages';

function read(file: string): string {
  return fs.readFileSync(`${PAGES_DIR}/${file}`, 'utf8');
}

describe('public pages exist, route correctly, and make no network calls', () => {
  test('HomePage exists with hero, CTAs, plans, limits, footer links', () => {
    const src = read('HomePage.tsx');
    assert.ok(src.includes('Arcametra'), 'brand present');
    assert.ok(src.includes('Rule-based ICT/SMC chart analysis'), 'hero line present');
    assert.ok(src.includes('Get started'), 'get-started CTA present');
    assert.ok(src.includes('Sign in'), 'sign-in CTA present');
    assert.ok(src.includes('XAUUSD'), 'markets mentioned');
    assert.ok(src.includes('BTCUSD'), 'markets mentioned');
    assert.ok(src.includes('3 analyses'), 'free quota mentioned');
    assert.ok(src.includes('350 analyses'), 'pro quota mentioned');
    assert.ok(src.includes('Unlimited'), 'max quota mentioned');
    assert.ok(src.includes('$10'), 'pro price mentioned');
    assert.ok(src.includes('$50'), 'max price mentioned');
    assert.ok(src.includes('Not financial advice'), 'disclaimer present');
    assert.ok(src.includes('Privacy Policy'), 'privacy link present');
    assert.ok(src.includes('Terms of Service'), 'terms link present');
  });

  test('PrivacyPage exists with accurate sections', () => {
    const src = read('PrivacyPage.tsx');
    assert.ok(src.includes('Privacy Policy'), 'title present');
    assert.ok(src.includes('10 December 2026'), 'last updated present');
    assert.ok(src.includes('What we collect'), 'collection section present');
    assert.ok(src.includes('hashed by Supabase Auth'), 'auth hashing noted');
    assert.ok(src.includes('biquote.io'), 'market data provider noted');
    assert.ok(src.includes('Browser storage'), 'browser storage noted');
    assert.ok(src.includes('Not financial advice'), 'disclaimer present');
  });

  test('TermsPage exists with accurate sections', () => {
    const src = read('TermsPage.tsx');
    assert.ok(src.includes('Terms of Service'), 'title present');
    assert.ok(src.includes('10 December 2026'), 'last updated present');
    assert.ok(src.includes('not financial advice'), 'not-financial-advice present');
    assert.ok(src.includes('rule-based code'), 'analysis method noted');
    assert.ok(src.includes('biquote.io'), 'market data provider noted');
    assert.ok(src.includes('18 or older'), 'age noted');
    assert.ok(src.includes('3 market analyses per day'), 'free quota noted');
    assert.ok(src.includes('350 market analyses per month'), 'pro quota noted');
    assert.ok(src.includes('Unlimited market analyses'), 'max quota noted');
    assert.ok(src.includes('Razorpay'), 'payment processor noted');
    assert.ok(src.includes('payments are final'), 'refund default present');
    assert.ok(src.includes('as is'), 'as-is clause present');
    assert.ok(src.includes('Contact details (email address) for Arcametra are not yet configured'), 'contact TODO present');
  });

  test('App.tsx routes /, /privacy, /terms to the public pages', () => {
    const app = fs.readFileSync('src/App.tsx', 'utf8');
    assert.ok(app.includes('import { HomePage } from'), 'HomePage imported');
    assert.ok(app.includes('import { PrivacyPage } from'), 'PrivacyPage imported');
    assert.ok(app.includes('import { TermsPage } from'), 'TermsPage imported');
    assert.ok(app.includes('<Route path="/" element={<HomePage />}'), 'root route is HomePage');
    assert.ok(app.includes('<Route path="/privacy" element={<PrivacyPage />}'), 'privacy route present');
    assert.ok(app.includes('<Route path="/terms" element={<TermsPage />}'), 'terms route present');
    assert.ok(app.includes('<Route path="*" element={<Navigate to="/" replace />}'), 'fallback goes to home');
  });

  test('public page modules make no fetch/supabase/api calls', () => {
    const files = [
      'src/pages/HomePage.tsx',
      'src/pages/PrivacyPage.tsx',
      'src/pages/TermsPage.tsx',
      'src/components/Footer.tsx',
    ];
    const banned = ['fetch(', 'supabase', '/api/', 'XMLHttpRequest', 'WebSocket'];
    for (const file of files) {
      const src = fs.readFileSync(file, 'utf8');
      for (const token of banned) {
        assert.ok(!src.includes(token), `${file} must not reference ${token}`);
      }
    }
  });

  test('LoginPage consent text present (source check)', () => {
    const src = read('LoginPage.tsx');
    assert.ok(src.includes('By continuing you agree'), 'consent sentence present');
    assert.ok(src.includes('Terms of Service'), 'terms link present');
    assert.ok(src.includes('Privacy Policy'), 'privacy link present');
  });

  test('Footer includes privacy/terms/contact and TV attribution', () => {
    const src = fs.readFileSync('src/components/Footer.tsx', 'utf8');
    assert.ok(src.includes('Privacy Policy'), 'footer privacy link');
    assert.ok(src.includes('Terms of Service'), 'footer terms link');
    assert.ok(src.includes('Contact'), 'footer contact link');
    assert.ok(src.includes('TradingView Lightweight Charts'), 'TV attribution');
    assert.ok(src.includes('Not financial advice'), 'footer disclaimer');
  });
});