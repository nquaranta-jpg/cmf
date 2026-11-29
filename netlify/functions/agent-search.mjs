// GET /.well-known/search?q=... (and QUERY / POST with a plain-text or {"q": "..."} body): the site's own pages,
// as Markdown, for AI agents. Same contract as Cloudflare's Search for Agents. Read-only, no personal data,
// nothing generated: every result is text already published on the site. Logic in lib/agentsearch.mjs.
import index from './lib/search-index.mjs';
import { handleSearch } from './lib/agentsearch.mjs';

export const config = { path: '/.well-known/search' };

export default (req) => handleSearch(req, index);
