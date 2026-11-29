// Builds the agent search index (netlify/functions/lib/search-index.mjs) from the public pages at deploy time:
// every page in sitemap.xml plus the VGLI calculator, and the Insights & News snapshot. Run by the Netlify build.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE, htmlToMarkdown, buildIndex } from '../netlify/functions/lib/agentsearch.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The repo file behind a public path ("/products/iul" -> products/iul.html, "/for/founders" -> for/founders/index.html). */
export function fileFor(path) {
  const p = path.replace(/^\/+|\/+$/g, '');
  const tries = p ? [`${p}.html`, `${p}/index.html`, p] : ['index.html'];
  return tries.map((t) => join(root, t)).find((f) => existsSync(f) && f.endsWith('.html')) || null;
}

export function pagePaths() {
  const sitemap = readFileSync(join(root, 'sitemap.xml'), 'utf8');
  const paths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
  return [...new Set([...paths, '/vgli-calculator'])].filter((p) => !/^\/(onboarding|launch\/(login|app))/.test(p));
}

export function buildSiteIndex() {
  const pages = [];
  for (const path of pagePaths()) {
    const file = fileFor(path);
    if (!file) continue;
    pages.push(htmlToMarkdown(readFileSync(file, 'utf8'), SITE + path));
  }
  try {
    const items = JSON.parse(readFileSync(join(root, 'data/insights.json'), 'utf8')).items || [];
    pages.push({
      url: `${SITE}/insights`, title: 'Insights & News', description: '',
      markdown: items.map((i) => `### ${i.title}\n\n${i.type}, ${i.date}. ${i.summary} [Read it](${i.url?.startsWith('/') ? SITE + i.url : i.url})`).join('\n\n')
    });
  } catch { /* no snapshot */ }
  return buildIndex(pages.filter((p) => p.markdown));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const index = buildSiteIndex();
  writeFileSync(join(root, 'netlify/functions/lib/search-index.mjs'), `// Built by scripts/build-search-index.mjs at deploy time. Do not edit.\nexport default ${JSON.stringify(index)};\n`);
  console.log(`Agent search index: ${index.docs.length} sections from ${new Set(index.docs.map((d) => d.url)).size} pages.`);
}
