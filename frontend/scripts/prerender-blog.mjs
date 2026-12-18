// Prerenders a static HTML page per blog post into dist/blog/<slug>.html.
//
// Why: blog posts live in Supabase and the SPA only renders an article after
// fetching the profile API (3.5-5s+ on Cloud Run). Google's renderer often
// snapshots before that fetch lands, sees the loading / "Article Not Found"
// state with the homepage canonical from index.html, and classifies the URL
// as a soft 404. Serving real article HTML + correct head tags in the
// initial response fixes indexing; the SPA still boots on top for users
// (React replaces #root content on load), so navigation/design are unchanged.
//
// Runs after `vite build` (see package.json). If the API is unreachable it
// logs a warning and exits 0, leaving the SPA fallback behaviour, so a
// backend hiccup can never break a deploy. Posts published after a deploy
// get their prerendered page on the next deploy; until then the SPA route
// still serves them to visitors.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const SITE = 'https://adarshsingh.in';
const API_URL =
  process.env.SITEMAP_API_URL ||
  'https://api.adarshsingh.in/api/v1/portfolio/profile?mode=general';

const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..');

// Original proof for the Muse invite post: verified line plus his own
// Settings screenshot. The image ships as a base64 text asset because the
// GitHub connector used for pushes only carries UTF-8 files; it is decoded
// into dist/blog/ at build time and served as a normal static image.
const MUSE_SLUG = 'muse-invite-code-india-get-1-billion-free-tokens-in-2026';
const MUSE_VERIFIED_LINE =
  'Update on 18 December 2026: new code TNLXMC. If it is exhausted, DM me and I will share the next one.';
const MUSE_IMG_SRC = '/blog/muse-redeem-settings.jpg';
const MUSE_IMG_ALT =
  'Muse app Settings screen showing the Redeem referral code option';
const distDir = join(rootDir, 'dist');
const templatePath = join(distDir, 'index.html');

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// Minimal markdown -> HTML for the crawler-visible article body. The SPA
// re-renders the rich version for humans; this only needs faithful text,
// headings and links in the initial HTML.
function inlineMd(text) {
  return esc(text)
    .replace(/!\[([^\]]*)\]\((https?:[^)\s]+)\)/g, '<img src="$2" alt="$1" loading="lazy" />')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+|\/[^)\s]*)\)/g, '<a href="$2">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

function markdownToHtml(md) {
  const lines = String(md || '').split('\n');
  const out = [];
  let inCode = false;
  let codeBuf = [];
  let listType = null;
  const closeList = () => {
    if (listType) {
      out.push(listType === 'ul' ? '</ul>' : '</ol>');
      listType = null;
    }
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (line.trim().startsWith('```')) {
      if (inCode) {
        out.push(`<pre><code>${esc(codeBuf.join('\n'))}</code></pre>`);
        codeBuf = [];
        inCode = false;
      } else {
        closeList();
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(raw);
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      closeList();
      const level = Math.min(heading[1].length + 1, 4); // article H1 is the title
      out.push(`<h${level}>${inlineMd(heading[2].trim())}</h${level}>`);
      continue;
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      closeList();
      out.push('<hr />');
      continue;
    }
    const ul = line.match(/^\s*[-*]\s+(.+)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (ul || ol) {
      const type = ul ? 'ul' : 'ol';
      if (listType !== type) {
        closeList();
        out.push(`<${type}>`);
        listType = type;
      }
      out.push(`<li>${inlineMd((ul || ol)[1])}</li>`);
      continue;
    }
    closeList();
    if (!line.trim()) continue;
    if (line.trim().startsWith('>')) {
      out.push(`<blockquote>${inlineMd(line.trim().replace(/^>\s?/, ''))}</blockquote>`);
      continue;
    }
    out.push(`<p>${inlineMd(line.trim())}</p>`);
  }
  if (inCode && codeBuf.length) out.push(`<pre><code>${esc(codeBuf.join('\n'))}</code></pre>`);
  closeList();
  return out.join('\n');
}

function replaceTag(html, regex, replacement) {
  return regex.test(html) ? html.replace(regex, replacement) : html;
}

function buildPostHtml(template, blog) {
  const url = `${SITE}/blog/${blog.id}`;
  const title = `${blog.title} | Adarsh Singh`;
  const description = blog.excerpt || blog.title;
  let html = template;

  html = replaceTag(html, /<title[^>]*>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`);
  html = replaceTag(
    html,
    /<meta name="description"[^>]*>/,
    `<meta name="description" content="${esc(description)}" />`
  );
  html = replaceTag(
    html,
    /<meta name="keywords"[^>]*>/,
    `<meta name="keywords" content="${esc(`${blog.category || 'Blog'}, Software Engineering, Adarsh Singh`)}" />`
  );
  html = replaceTag(
    html,
    /<link rel="canonical"[^>]*>/,
    `<link rel="canonical" href="${url}" />`
  );
  const og = {
    'og:type': 'article',
    'og:title': title,
    'og:description': description,
    'og:url': url,
  };
  for (const [prop, value] of Object.entries(og)) {
    html = replaceTag(
      html,
      new RegExp(`<meta property="${prop}"[^>]*>`),
      `<meta property="${prop}" content="${esc(value)}" />`
    );
  }
  const tw = { 'twitter:title': title, 'twitter:description': description };
  for (const [name, value] of Object.entries(tw)) {
    html = replaceTag(
      html,
      new RegExp(`<meta name="${name}"[^>]*>`),
      `<meta name="${name}" content="${esc(value)}" />`
    );
  }

  const schema = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: blog.title,
    description,
    datePublished: blog.date,
    mainEntityOfPage: url,
    author: { '@type': 'Person', name: 'Adarsh Singh', url: SITE },
    publisher: {
      '@type': 'Organization',
      name: 'Adarsh Singh',
      logo: { '@type': 'ImageObject', url: `${SITE}/og-image.png` },
    },
  };
  html = html.replace(
    '</head>',
    `<script type="application/ld+json">${JSON.stringify(schema)}</script>\n</head>`
  );

  const article = [
    '<main>',
    '<nav><a href="/blog">Blog</a></nav>',
    '<article>',
    blog.category ? `<p>${esc(blog.category)}</p>` : '',
    `<h1>${esc(blog.title)}</h1>`,
    blog.excerpt ? `<p>${esc(blog.excerpt)}</p>` : '',
    `<p>Adarsh Singh${blog.date ? ` · <time datetime="${esc(blog.date)}">${esc(blog.date)}</time>` : ''}</p>`,
    blog.id === MUSE_SLUG ? `<p>${esc(MUSE_VERIFIED_LINE)}</p>` : '',
    blog.id === MUSE_SLUG
      ? `<figure><img src="${MUSE_IMG_SRC}" alt="${esc(MUSE_IMG_ALT)}" loading="lazy" /></figure>`
      : '',
    markdownToHtml(blog.content),
    '</article>',
    '</main>',
  ]
    .filter(Boolean)
    .join('\n');

  html = html.replace('<div id="root"></div>', `<div id="root">${article}</div>`);
  return html;
}

async function main() {
  if (!existsSync(templatePath)) {
    console.warn('[prerender] dist/index.html not found; skipping');
    return;
  }
  let blogs;
  try {
    const res = await fetch(API_URL, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`API responded ${res.status}`);
    const data = await res.json();
    blogs = Array.isArray(data.blogs) ? data.blogs : [];
    if (blogs.length === 0) throw new Error('API returned no blogs');
  } catch (err) {
    console.warn(`[prerender] Skipping (${err.message}); SPA fallback remains`);
    return;
  }

  const template = readFileSync(templatePath, 'utf8');
  const outDir = join(distDir, 'blog');
  mkdirSync(outDir, { recursive: true });
  let count = 0;
  for (const blog of blogs) {
    if (!blog || !blog.id || !blog.title) continue;
    // Slug ids only: never let an id escape the output directory.
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(blog.id)) continue;
    writeFileSync(join(outDir, `${blog.id}.html`), buildPostHtml(template, blog));
    count += 1;
  }
  console.log(`[prerender] Wrote ${count} blog pages to dist/blog/`);

  // Decode the Muse proof screenshot into dist/blog/ as a static image.
  try {
    const b64 = readFileSync(
      join(rootDir, 'scripts', 'assets', 'muse-redeem-settings.jpg.b64'),
      'utf8'
    );
    writeFileSync(join(outDir, 'muse-redeem-settings.jpg'), Buffer.from(b64, 'base64'));
    console.log('[prerender] Wrote muse-redeem-settings.jpg');
  } catch (err) {
    console.warn(`[prerender] Proof image skipped (${err.message})`);
  }

  // Homepage internal links in initial HTML: the SPA shell otherwise gives
  // crawlers no anchor to any post. React replaces #root on load, so users
  // see the normal homepage; crawlers get real links to the latest posts.
  try {
    const latest = [...blogs]
      .filter((b) => b && b.id && b.title && /^[a-z0-9][a-z0-9-]*$/i.test(b.id))
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
      .slice(0, 3);
    if (latest.length) {
      const links = latest
        .map((b) => `<li><a href="/blog/${b.id}">${esc(b.title)}</a></li>`)
        .join('\n');
      const home = template.replace(
        '<div id="root"></div>',
        `<div id="root"><main><h1>Adarsh Singh</h1><nav><a href="/blog">Blog</a></nav><section><h2>Latest writing</h2><ul>${links}</ul></section></main></div>`
      );
      if (home !== template) {
        writeFileSync(templatePath, home);
        console.log('[prerender] Homepage latest writing links injected');
      }
    }
  } catch (err) {
    console.warn(`[prerender] Homepage links skipped (${err.message})`);
  }
}

main();
