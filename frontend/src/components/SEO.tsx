import React, { useEffect } from 'react';

interface SEOProps {
  title: string;
  description: string;
  keywords?: string;
  canonicalUrl?: string;
  ogImage?: string;
  ogType?: string;
  schema?: any;
}

// React 19 hoists the tags below into <head>, but the static copies baked
// into index.html stay there too, so crawlers saw two titles, two
// descriptions and two canonicals (page + homepage) on every route.
// Static tags are marked data-static-seo in index.html; once a route renders
// its own SEO tags, remove the static copies and any other duplicates so
// exactly one of each remains.
const SINGLETON_SELECTORS = [
  'title',
  'meta[name="description"]',
  'meta[name="keywords"]',
  'link[rel="canonical"]',
  'meta[property="og:title"]',
  'meta[property="og:description"]',
  'meta[property="og:type"]',
  'meta[property="og:url"]',
  'meta[property="og:image"]',
  'meta[name="twitter:card"]',
  'meta[name="twitter:title"]',
  'meta[name="twitter:description"]',
  'meta[name="twitter:image"]',
];

function dedupeHeadTags() {
  document.head
    .querySelectorAll('[data-static-seo]')
    .forEach((el) => el.remove());
  for (const selector of SINGLETON_SELECTORS) {
    const matches = document.head.querySelectorAll(selector);
    // Keep the last one: React hoists route tags after the static ones.
    matches.forEach((el, i) => {
      if (i < matches.length - 1) el.remove();
    });
  }
}

export default function SEO({
  title,
  description,
  keywords,
  canonicalUrl = 'https://adarshsingh.in',
  ogImage = 'https://adarshsingh.in/og-image.png',
  ogType = 'website',
  schema
}: SEOProps) {
  useEffect(() => {
    dedupeHeadTags();
  }, [title, description, canonicalUrl]);

  return (
    <>
      <title>{title}</title>
      <meta name="description" content={description} />
      {keywords && <meta name="keywords" content={keywords} />}
      <link rel="canonical" href={canonicalUrl} />

      {/* Open Graph */}
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta property="og:type" content={ogType} />
      <meta property="og:url" content={canonicalUrl} />
      <meta property="og:image" content={ogImage} />
      <meta property="og:site_name" content="Adarsh Singh Portfolio" />

      {/* Twitter */}
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={title} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={ogImage} />

      {/* JSON-LD Hoisting */}
      {schema && (
        <script type="application/ld+json">
          {JSON.stringify(schema)}
        </script>
      )}
    </>
  );
}
