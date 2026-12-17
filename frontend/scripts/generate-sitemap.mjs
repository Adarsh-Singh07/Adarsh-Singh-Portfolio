// Generates public/sitemap.xml at build time from live blog data.
//
// Blog posts live in Supabase and are served by the backend profile API, so a
// hand-maintained sitemap goes stale the moment a post is published. This
// script runs before `vite build` (see package.json) and rewrites
// public/sitemap.xml with every published post and its real date. If the API
// is unreachable it leaves the committed sitemap untouched and exits 0, so a
// backend hiccup can never break a deploy.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const SITE = 'https://adarshsingh.in';
const API_URL =
  process.env.SITEMAP_API_URL ||
  'https://api.adarshsingh.in/api/v1/portfolio/profile?mode=general';

const outPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'sitemap.xml');

// Static routes (path, changefreq, priority). /blog lastmod is filled in from
// the newest post below.
const STATIC_ROUTES = [
  ['/', 'weekly', '1.0'],
  ['/resume', 'weekly', '0.9'],
  ['/skills', 'monthly', '0.8'],
  ['/projects', 'weekly', '0.9'],
  ['/projects/on-demand-service-platform-agentic-ai-rag', 'monthly', '0.85'],
  ['/projects/intelligent-email-campaign-automation-openai', 'monthly', '0.8'],
  ['/projects/indian-sign-language-ml-translation', 'monthly', '0.8'],
  ['/projects/emivo', 'weekly', '0.95'],
  ['/projects/interviewos', 'monthly', '0.85'],
  ['/projects/financial-lakehouse-etl', 'monthly', '0.85'],
  ['/certifications', 'monthly', '0.8'],
  ['/timeline', 'monthly', '0.7'],
  ['/contact', 'monthly', '0.9'],
];

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function urlEntry(loc, lastmod, changefreq, priority, extra = '') {
  return [
    '  <url>',
    `    <loc>${esc(loc)}</loc>`,
    lastmod ? `    <lastmod>${lastmod}</lastmod>` : null,
    `    <changefreq>${changefreq}</changefreq>`,
    `    <priority>${priority}</priority>`,
    extra || null,
    '  </url>',
  ]
    .filter(Boolean)
    .join('\n');
}

async function main() {
  let blogs;
  try {
    const res = await fetch(API_URL, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`API responded ${res.status}`);
    const data = await res.json();
    blogs = Array.isArray(data.blogs) ? data.blogs : [];
    if (blogs.length === 0) throw new Error('API returned no blogs');
  } catch (err) {
    console.warn(`[sitemap] Skipping regeneration (${err.message}); keeping committed sitemap.xml`);
    return;
  }

  const posts = blogs
    .filter((b) => b && b.id)
    .map((b) => ({ id: b.id, date: /^\d{4}-\d{2}-\d{2}/.test(b.date || '') ? b.date.slice(0, 10) : null }))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const newestPostDate = posts.find((p) => p.date)?.date || null;

  const entries = STATIC_ROUTES.map(([path, changefreq, priority]) =>
    urlEntry(
      `${SITE}${path}`,
      path === '/' ? newestPostDate : null,
      changefreq,
      priority,
      path === '/'
        ? '    <image:image>\n      <image:loc>https://adarshsingh.in/og-image.png</image:loc>\n      <image:title>Adarsh Singh AI &amp; Data Engineering Portfolio</image:title>\n    </image:image>'
        : ''
    )
  );

  entries.push(urlEntry(`${SITE}/blog`, newestPostDate, 'weekly', '0.8'));
  for (const post of posts) {
    entries.push(urlEntry(`${SITE}/blog/${post.id}`, post.date, 'monthly', '0.85'));
  }

  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n' +
    '        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n' +
    entries.join('\n') +
    '\n</urlset>\n';

  writeFileSync(outPath, xml);
  console.log(`[sitemap] Wrote ${entries.length} URLs (${posts.length} blog posts) to public/sitemap.xml`);
}

main();
