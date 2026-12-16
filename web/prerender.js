import { JSDOM } from 'jsdom';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { renderToString } from 'react-dom/server';
import React from 'react';
import { StaticRouter } from 'react-router-dom/server';

// Import all page components
import { HomePage } from './src/pages/HomePage.js';
import { AboutPage } from './src/pages/AboutPage.js';
import { ContactPage } from './src/pages/ContactPage.js';
import { PrivacyPage } from './pages/PrivacyPage.js';
import { TermsPage } from './pages/TermsPage.js';
import { RefundPolicyPage } from './pages/RefundPolicyPage.js';
import { LearnIctSmcBasicsPage } from './pages/LearnIctSmcBasicsPage.js';
import { LearnHowArcametraAnalysesPage } from './pages/LearnHowArcametraAnalysesPage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const routes = [
  { path: '/', component: HomePage },
  { path: '/about', component: AboutPage },
  { path: '/contact', component: ContactPage },
  { path: '/privacy', component: PrivacyPage },
  { path: '/terms', component: TermsPage },
  { path: '/refund-policy', component: RefundPolicyPage },
  { path: '/learn/ict-smc-basics', component: LearnIctSmcBasicsPage },
  { path: '/learn/how-arcametra-analyses', component: LearnHowArcametraAnalysesPage },
];

async function prerender() {
  const distDir = path.join(__dirname, 'dist');
  const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf-8');

  for (const route of routes) {
    try {
      const html = renderToString(
        React.createElement(StaticRouter, { location: route.path },
          React.createElement(route.component)
        )
      );

      // Inject the rendered HTML into the index.html template
      const fullHtml = indexHtml.replace(
        '<div id="root"></div>',
        `<div id="root">${html}</div>`
      );

      // Create route directory
      const routeDir = path.join(distDir, route.path === '/' ? '' : route.path.slice(1));
      fs.mkdirSync(routeDir, { recursive: true });

      // Write the prerendered HTML
      const outputPath = path.join(routeDir, 'index.html');
      fs.writeFileSync(outputPath, fullHtml);
      console.log(`Prerendered: ${route.path}`);
    } catch (err) {
      console.error(`Failed to prerender ${route.path}:`, err);
    }
  }
}

prerender().catch(console.error);