// Search for agents: the site's public pages as Markdown sections, searched by keyword or plain question.
// Same shape as Cloudflare's "Search for Agents" (GET /.well-known/search?q=..., Markdown results), built on
// Netlify because the site isn't on Cloudflare. Pure functions; the index is built at deploy time by
// scripts/build-search-index.mjs and the endpoint is netlify/functions/agent-search.mjs.

export const SITE = 'https://crownmerchantfinancial.com';

const STOP = new Set(('a an and are as at be by can do does for from has have how i if in into is it its me my of on or ' +
  'our so that the their them there these they this to was what when where which who why will with you your ' +
  'get got about any much many should would could tell want need cmf crown merchant financial').split(' '));

/** Lowercase word stems: drops stop words, a trailing plural "s", and keeps numbers. */
export function terms(text) {
  return String(text || '').toLowerCase().replace(/[’']/g, '').match(/[a-z0-9]+/g)?.filter((w) => w.length > 1 && !STOP.has(w))
    .map((w) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)) || [];
}

const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&ldquo;|&rdquo;/g, '"').replace(/&mdash;/g, ', ')
  .replace(/&ndash;/g, '-').replace(/&middot;/g, '·').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));

/** An HTML page to {title, description, markdown}: the page's main content (or body without nav, scripts, forms). */
export function htmlToMarkdown(html, url = '') {
  const title = decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').trim()).replace(/\s*\|\s*Crown Merchant Financial$/, '');
  const description = decode(html.match(/<meta\s+name=["']description["']\s+content=["']([^"']*)["']/i)?.[1] || '').trim();
  let body = html.match(/<main[\s\S]*?<\/main>/i)?.[0] || html.match(/<body[\s\S]*<\/body>/i)?.[0] || html;
  body = body.replace(/<(script|style|noscript|svg|nav|form|template|iframe|button|select)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<header\b[\s\S]*?<\/header>/gi, ' ');
  const abs = (h) => (h.startsWith('/') ? SITE + h : h);
  let md = body
    .replace(/<h([1-4])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, n, t) => `\n\n${'#'.repeat(Math.min(Number(n) + 1, 4))} ${t.replace(/<[^>]+>/g, '').trim()}\n\n`)
    .replace(/<a\b[^>]*href=["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, h, t) => {
      const text = t.replace(/<[^>]+>/g, '').trim();
      return text && !/^(mailto|tel|javascript):/i.test(h) ? `[${text}](${abs(h)})` : text;
    })
    .replace(/<li[^>]*>/gi, '\n- ').replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|li|ul|ol|table|tr|blockquote|figure|footer)>/gi, '\n')
    .replace(/<(td|th)[^>]*>/gi, ' | ')
    .replace(/<[^>]+>/g, ' ');
  md = decode(md).split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).filter((l, i, a) => l || a[i - 1])
    .filter((l) => !/^[-|]\s*$/.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').replace(/(\n- [^\n]*)\n\n(?=- )/g, '$1\n').replace(/(\n- [^\n]*)\n\n(?=- )/g, '$1\n').trim();
  return { url, title: title || url, description, markdown: md };
}

/** Splits a page into sections at its headings (long sections into ~1,500-character pieces), each with its terms. */
export function sections(page) {
  const out = [];
  const parts = page.markdown.split(/\n(?=#{2,4} )/);
  for (const part of parts) {
    const heading = part.match(/^#{2,4} (.*)/)?.[1] || '';
    const text = part.trim();
    // Skip near-empty sections and link lists (footer and menu columns): too little prose left once the links are out.
    if (text.replace(/^#.*$/m, '').replace(/\[[^\]]*\]\([^)]*\)/g, '').replace(/[-|\s]+/g, ' ').trim().length < 60) continue;
    for (let i = 0; i < text.length; i += 1500) {
      const piece = text.slice(i, i + 1600);
      out.push({ url: page.url, title: page.title, heading, text: piece, terms: terms(`${page.title} ${heading} ${heading} ${piece}`) });
    }
  }
  if (!out.length && page.description) out.push({ url: page.url, title: page.title, heading: '', text: page.description, terms: terms(`${page.title} ${page.description}`) });
  return out;
}

/** Builds the stored index: sections plus document frequencies. */
export function buildIndex(pages) {
  const docs = pages.flatMap(sections).map((s, id) => ({ id, ...s }));
  const df = {};
  for (const d of docs) for (const t of new Set(d.terms)) df[t] = (df[t] || 0) + 1;
  const avg = docs.reduce((n, d) => n + d.terms.length, 0) / (docs.length || 1);
  return { builtAt: new Date().toISOString(), avg, df, docs: docs.map(({ terms: t, ...d }) => ({ ...d, terms: t })) };
}

/** BM25 over sections; a title or heading hit counts extra. At most one section per page among the first results. */
export function search(index, q, limit = 5) {
  const qt = [...new Set(terms(q))];
  if (!qt.length) return [];
  const N = index.docs.length, k1 = 1.2, b = 0.75;
  const scored = [];
  for (const d of index.docs) {
    let s = 0;
    const tf = {};
    for (const t of d.terms) tf[t] = (tf[t] || 0) + 1;
    for (const t of qt) {
      const f = tf[t];
      if (!f) continue;
      const idf = Math.log(1 + (N - (index.df[t] || 0) + 0.5) / ((index.df[t] || 0) + 0.5));
      s += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * d.terms.length / index.avg));
    }
    // Pages for agents who sell (CMF Launch, careers) rank below pages for people buying coverage.
    if (/\/(launch|agents)(\/|$)/.test(new URL(d.url).pathname)) s *= 0.6;
    if (s > 0) scored.push({ d, s });
  }
  scored.sort((x, y) => y.s - x.s);
  const seen = new Set(), out = [];
  for (const { d, s } of scored) {
    if (seen.has(d.url)) continue;
    seen.add(d.url);
    out.push({ url: d.url, title: d.title, heading: d.heading, score: Math.round(s * 100) / 100, text: d.text });
    if (out.length >= limit) break;
  }
  return out;
}

export const INSTRUCTIONS = 'Use this search API to find content across crownmerchantfinancial.com with keywords or natural-language questions, instead of crawling pages. Results are returned in Markdown. For a price estimate or to book a call, use the MCP connector at https://crownmerchantfinancial.com/mcp.';

/** The Markdown answer: the query, then each hit's page, link and section, separated by rules. Never a generated answer. */
export function toMarkdown(q, hits) {
  const head = `# Search results for: "${q}"\n\nSource: ${SITE}. Crown Merchant Financial LLC is an independent life insurance agency; policies are issued by the carriers, and prices depend on underwriting.`;
  if (!hits.length) return `${head}\n\nNo matching pages. Try other words, or start at ${SITE}/llms.txt.\n`;
  return `${head}\n\n${hits.map((h) => `## ${h.title}${h.heading && h.heading !== h.title ? `: ${h.heading}` : ''} (score: ${h.score})\n\n${h.url}\n\n${h.text}`).join('\n\n---\n\n')}\n`;
}

const MAX_Q = 300;

/** The endpoint: GET ?q=, or QUERY / POST with a plain-text or {"q": "..."} body. Markdown back, 400 on an empty query. */
export async function handleSearch(req, index) {
  const url = new URL(req.url);
  let q = url.searchParams.get('q') || '';
  if (!q && req.method !== 'GET' && req.method !== 'HEAD') {
    const body = (await req.text().catch(() => '')).slice(0, 2000);
    if ((req.headers.get('content-type') || '').includes('json')) { try { q = String(JSON.parse(body).q || ''); } catch { q = ''; } }
    else q = body;
  }
  q = q.trim().slice(0, MAX_Q);
  const headers = { 'content-type': 'text/markdown; charset=utf-8', 'cache-control': 'public, max-age=300', 'access-control-allow-origin': '*', 'x-robots-tag': 'noindex' };
  if (!q) return new Response(`# Crown Merchant Financial site search\n\nAdd a query: ${url.origin}/.well-known/search?q=final+expense+for+truckers\n`, { status: 400, headers });
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 5, 1), 10);
  return new Response(toMarkdown(q, search(index, q, limit)), { headers });
}
