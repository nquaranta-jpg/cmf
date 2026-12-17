import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { render, snapshotItems, card, llmsSection } from '../scripts/build-static-insights.mjs';

describe('static Insights & News list', () => {
  const items = snapshotItems();

  it('committed /insights and llms.txt match the snapshot (run node scripts/build-static-insights.mjs)', () => {
    const out = render(items);
    for (const [file, text] of Object.entries(out)) expect(readFileSync(file, 'utf8')).toBe(text);
  });

  it('links every item in the page HTML, newest first', () => {
    const page = readFileSync('insights/index.html', 'utf8');
    for (const it of items) expect(page).toContain(`href="${it.url}"`);
    const dated = items.filter((it) => it.date).map((it) => it.date);
    expect([...dated].sort().reverse()).toEqual(dated);
  });

  it('lists insights and news in llms.txt with absolute links', () => {
    const s = llmsSection(items);
    expect(s).toContain('(https://crownmerchantfinancial.com/insights/how-we-run-on-ai)');
    expect(s).not.toContain('](/');
  });

  it('escapes text and marks outside links', () => {
    const c = card({ type: 'News', category: 'A&B', title: '<x>', summary: '"q"', url: 'https://example.com/a', date: '2026-01-02' });
    expect(c).toContain('&lt;x&gt;');
    expect(c).toContain('A&amp;B');
    expect(c).toContain('target="_blank"');
    expect(c).toContain('Jan 2, 2026');
  });
});
