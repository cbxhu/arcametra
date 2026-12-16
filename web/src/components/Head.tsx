import { useEffect, useMemo } from 'react';

interface HeadProps {
  title: string;
  description: string;
  ogImage?: string;
  ogType?: 'website' | 'article';
  path?: string;
  noIndex?: boolean;
  jsonLd?: Record<string, unknown>;
}

const SITE_NAME = 'Arcametra';
const BASE_URL = 'https://arcametra.vercel.app';

// Simple SSR-compatible Head component that renders meta tags directly
// For SSR/prerendering, these will be included in the HTML
// For client-side, they'll be injected via useEffect
export function Head({
  title,
  description,
  ogImage,
  ogType = 'website',
  path = '/',
  noIndex = false,
  jsonLd,
}: HeadProps) {
  const fullTitle = title === SITE_NAME ? SITE_NAME : `${title} | ${SITE_NAME}`;
  const url = `${BASE_URL}${path}`;
  const image = ogImage ?? `${BASE_URL}/og-image.png`;

  // This component renders meta tags for SSR/prerendering
  // The useEffect below handles client-side navigation updates
  useEffect(() => {
    document.title = fullTitle;

    const setOrReplace = (name: string, value: string, attr = 'name') => {
      let el = document.querySelector(`meta[${attr}="${name}"]`);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, name);
        document.head.appendChild(el);
      }
      el.setAttribute('content', value);
    };

    setOrReplace('description', description);
    setOrReplace('og:title', fullTitle, 'property');
    setOrReplace('og:description', description, 'property');
    setOrReplace('og:type', ogType, 'property');
    setOrReplace('og:url', url, 'property');
    setOrReplace('og:image', image, 'property');
    setOrReplace('og:site_name', SITE_NAME, 'property');
    setOrReplace('og:locale', 'en_US', 'property');
    setOrReplace('twitter:card', 'summary_large_image', 'property');
    setOrReplace('twitter:title', fullTitle, 'property');
    setOrReplace('twitter:description', description, 'property');
    setOrReplace('twitter:image', image, 'property');

    // Canonical link
    let link = document.querySelector('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.setAttribute('rel', 'canonical');
      document.head.appendChild(link);
    }
    link.setAttribute('href', url);

    // Robots meta for noindex pages
    let robotsMeta = document.querySelector('meta[name="robots"]');
    if (noIndex) {
      if (!robotsMeta) {
        robotsMeta = document.createElement('meta');
        robotsMeta.setAttribute('name', 'robots');
        document.head.appendChild(robotsMeta);
      }
      robotsMeta.setAttribute('content', 'noindex,nofollow');
    } else if (robotsMeta) {
      robotsMeta.remove();
    }

    // JSON-LD
    if (jsonLd) {
      let jsonLdScript = document.querySelector('script[type="application/ld+json"][data-page]');
      if (!jsonLdScript) {
        jsonLdScript = document.createElement('script');
        jsonLdScript.setAttribute('type', 'application/ld+json');
        jsonLdScript.setAttribute('data-page', 'true');
        document.head.appendChild(jsonLdScript);
      }
      jsonLdScript.textContent = JSON.stringify(jsonLd);
    } else {
      const existingJsonLd = document.querySelector('script[type="application/ld+json"][data-page]');
      if (existingJsonLd) {
        existingJsonLd.remove();
      }
    }

    return () => {
      if (document.title === fullTitle) {
        document.title = SITE_NAME;
      }
    };
  }, [title, description, ogImage, ogType, path, url, image, fullTitle, noIndex, jsonLd]);

  // Return null - the meta tags are managed via useEffect for client-side
  // For SSR/prerendering, vite-react-ssg will capture the initial render
  // We use a different approach: render the meta tags as a fragment for SSR
  if (typeof window === 'undefined') {
    // Server-side rendering - return the meta tags
    return (
      <>
        <title>{fullTitle}</title>
        <meta name="description" content={description} />
        <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
        <link rel="canonical" href={url} />
        <meta property="og:title" content={fullTitle} />
        <meta property="og:description" content={description} />
        <meta property="og:type" content={ogType} />
        <meta property="og:url" content={url} />
        <meta property="og:image" content={image} />
        <meta property="og:site_name" content={SITE_NAME} />
        <meta property="og:locale" content="en_US" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={fullTitle} />
        <meta name="twitter:description" content={description} />
        <meta name="twitter:image" content={image} />
        {noIndex && <meta name="robots" content="noindex,nofollow" />}
        {jsonLd && (
          <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
        )}
      </>
    );
  }

  return null;
}