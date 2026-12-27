// Writes the Insights & News list into the static HTML of /insights and into llms.txt, from the fallback snapshot
// data/insights.json. The live list still comes from the Google Sheet in the browser (js/insights.js replaces the
// static cards), but AI crawlers and other readers that don't run JavaScript now see a real link to every item.
// Run by the Netlify build before the search index; the output is also committed, and a test checks it is in sync.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://crownmerchantfinancial.com';
const START = '<!-- insights:static -->';
const END = '<!-- /insights:static -->';
const CTA = { Guide: 'Read the guide', Tool: 'Open the tool', Workshop: 'See the workshop', News: 'Read more', Insight: 'Read' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtDate = (d) => {
  if (!d) return '';
  const p = d.split('-');
  return `${MONTHS[Number(p[1]) - 1]} ${Number(p[2])}, ${p[0]}`;
};

/** The snapshot's items, newest dated first, undated after them in file order (the same order as the live feed). */
export function snapshotItems(data = JSON.parse(readFileSync(join(root, 'data/insights.json'), 'utf8'))) {
  const items = (data.items || []).filter((it) => it && it.title && it.url).map((it, order) => ({ ...it, order }));
  items.sort((a, b) => {
    if (a.date && b.date) return b.date.localeCompare(a.date) || a.order - b.order;
    if (a.date) return -1;
    if (b.date) return 1;
    return a.order - b.order;
  });
  return items.map(({ order, ...it }) => it);
}

/** One card, the same markup js/insights.js draws, so the page looks the same before and after the live list loads. */
export function card(it) {
  const external = /^https?:/.test(it.url);
  const date = fmtDate(it.date);
  return (
    `<a class="ins-card" href="${esc(it.url)}"${external ? ' target="_blank" rel="noopener noreferrer"' : ''} data-type="${esc(it.type)}">` +
    `<span class="ins-meta"><span class="ins-tag">${esc(it.type)}${it.category ? ` &middot; ${esc(it.category)}` : ''}</span>` +
    `${date ? `<span class="ins-date">${esc(date)}</span>` : ''}</span>` +
    `<h3>${esc(it.title)}</h3><p>${esc(it.summary)}</p><span class="ins-cta">${esc(CTA[it.type] || 'Read')} &rarr;</span></a>`
  );
}

/** The llms.txt section: every Insight and News item with its summary, as absolute links. */
export function llmsSection(items) {
  const lines = items
    .filter((it) => it.type === 'Insight' || it.type === 'News')
    .map((it) => `- [${it.title}](${/^https?:/.test(it.url) ? it.url : SITE + it.url}): ${it.summary}`);
  return `## Insights & News\n\n${lines.join('\n')}\n`;
}

function between(text, block, file) {
  const s = text.indexOf(START);
  const e = text.indexOf(END);
  if (s < 0 || e < s) throw new Error(`${file}: missing ${START} ... ${END} markers`);
  return text.slice(0, s + START.length) + block + text.slice(e);
}

/** The two files as they should read, from the snapshot. */
export function render(items = snapshotItems()) {
  const page = readFileSync(join(root, 'insights/index.html'), 'utf8');
  const llms = readFileSync(join(root, 'llms.txt'), 'utf8');
  return {
    'insights/index.html': between(page, '\n' + items.map(card).join('\n') + '\n', 'insights/index.html'),
    'llms.txt': between(llms, '\n' + llmsSection(items), 'llms.txt'),
  };
}

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  const out = render();
  for (const [file, text] of Object.entries(out)) writeFileSync(join(root, file), text);
  console.log(`static insights: ${snapshotItems().length} items written to insights/index.html and llms.txt`);
}
