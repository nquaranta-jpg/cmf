// Types for build-search-index.mjs (used by tests/agentsearch.test.ts under `npm run typecheck`).
import type { Index } from '../netlify/functions/lib/agentsearch.mjs';
export function fileFor(path: string): string | null;
export function pagePaths(): string[];
export function buildSiteIndex(): Index;
