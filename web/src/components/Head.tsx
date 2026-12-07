import { useEffect } from 'react';

interface HeadProps {
  title: string;
  description: string;
  ogImage?: string;
  ogType?: 'website' | 'article';
  path?: string;
}

const SITE_NAME = 'Arcametra';
const BASE_URL = import.meta.env.VITE_SITE_URL ?? 'https://arcametra.com';

export function Head({ title, description, ogImage, ogType = 'website', path = '/' }: HeadProps) {
  const fullTitle = title === SITE_NAME ? SITE_NAME : `${title} | ${SITE_NAME}`;
  const url = `${BASE_URL}${path}`;
  const image = ogImage ?? `${BASE_URL}/og-default.png`;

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

    return () => {
      // Restore a sensible default title on unmount so other pages aren't stuck.
      if (document.title === fullTitle) {
        document.title = SITE_NAME;
      }
    };
  }, [title, description, ogImage, ogType, path, url, image, fullTitle]);

  return null;
}
