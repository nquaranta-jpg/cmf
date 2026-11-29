// Types for agentsearch.mjs (used by tests/agentsearch.test.ts under `npm run typecheck`).
export const SITE: string;
export const INSTRUCTIONS: string;
export interface Page { url: string; title: string; description: string; markdown: string }
export interface Doc { id: number; url: string; title: string; heading: string; text: string; terms: string[] }
export interface Index { builtAt: string; avg: number; df: Record<string, number>; docs: Doc[] }
export interface Hit { url: string; title: string; heading: string; score: number; text: string }
export function terms(text: string): string[];
export function htmlToMarkdown(html: string, url?: string): Page;
export function sections(page: Page): Omit<Doc, 'id'>[];
export function buildIndex(pages: Page[]): Index;
export function search(index: Index, q: string, limit?: number): Hit[];
export function toMarkdown(q: string, hits: Hit[]): string;
export function handleSearch(req: Request, index: Index): Promise<Response>;
