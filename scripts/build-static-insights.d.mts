// Types for build-static-insights.mjs (used by tests/insights-static.test.ts under `npm run typecheck`).
export interface InsightItem { type: string; category?: string; title: string; summary?: string; url: string; date?: string; featured?: boolean }
export function snapshotItems(data?: { items?: InsightItem[] }): InsightItem[];
export function card(it: InsightItem): string;
export function llmsSection(items: InsightItem[]): string;
export function render(items?: InsightItem[]): Record<string, string>;
