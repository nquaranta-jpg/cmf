import { describe, it, expect } from 'vitest';
import { handleSearch, htmlToMarkdown, search, terms, toMarkdown } from '../netlify/functions/lib/agentsearch.mjs';
import { buildSiteIndex } from '../scripts/build-search-index.mjs';

const index = buildSiteIndex();
const handler = (r: Request) => handleSearch(r, index);

describe('search for agents', () => {
  it('turns a page into Markdown without scripts, forms or menus', () => {
    const p = htmlToMarkdown('<html><head><title>Term Life | Crown Merchant Financial</title></head><body><nav>Menu</nav><main><h1>Term</h1><p>Covers <a href="/quote">a set term</a>.</p><script>x()</script><form><input></form></main></body></html>', 'u');
    expect(p.title).toBe('Term Life');
    expect(p.markdown).toContain('## Term');
    expect(p.markdown).toContain('[a set term](https://crownmerchantfinancial.com/quote)');
    expect(p.markdown).not.toMatch(/Menu|x\(\)/);
  });
  it('indexes every public page in the sitemap', () => {
    const urls = new Set(index.docs.map((d) => d.url));
    for (const u of ['/', '/products/iul', '/products/final-expense', '/for/owner-operators', '/vgli-calculator', '/insights'])
      expect(urls.has('https://crownmerchantfinancial.com' + u)).toBe(true);
    expect([...urls].some((u) => /onboarding|launch\/app/.test(u))).toBe(false);
  });
  it('finds the right page for plain questions, one section per page', () => {
    expect(search(index, 'key person and buy-sell coverage for founders')[0].url).toMatch(/\/for\/founders$/);
    expect(search(index, 'what does IUL do')[0].url).toMatch(/\/products\/iul$/);
    const hits = search(index, 'final expense', 5);
    expect(new Set(hits.map((h) => h.url)).size).toBe(hits.length);
    expect(search(index, 'the and of')).toEqual([]);
    expect(terms('Truckers’ policies')).toEqual(['trucker', 'policie']);
  });
  it('answers in Markdown with the query, links and the carrier note', () => {
    const md = toMarkdown('iul', search(index, 'iul', 2));
    expect(md).toMatch(/^# Search results for: "iul"/);
    expect(md).toContain('https://crownmerchantfinancial.com/products/iul');
    expect(md).toContain('policies are issued by the carriers');
    expect(md).not.toContain('—');
  });
  it('serves GET ?q=, a JSON body, and refuses an empty query', async () => {
    const a = await handler(new Request('https://x.test/.well-known/search?q=term+life'));
    expect(a.status).toBe(200);
    expect(a.headers.get('content-type')).toContain('text/markdown');
    expect(await a.text()).toContain('/products/term-life');
    const b = await handler(new Request('https://x.test/.well-known/search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ q: 'VGLI' }) }));
    expect(await b.text()).toContain('vgli');
    expect((await handler(new Request('https://x.test/.well-known/search'))).status).toBe(400);
  });
  it('every indexed page carries the agent discovery tags', async () => {
    const { pagePaths, fileFor } = await import('../scripts/build-search-index.mjs');
    const { readFileSync } = await import('node:fs');
    for (const p of pagePaths()) {
      const h = readFileSync(fileFor(p)!, 'utf8');
      expect(h, p).toContain('<meta name="agent:endpoint" content="https://crownmerchantfinancial.com/.well-known/search?q={query}" />');
    }
  });
});
