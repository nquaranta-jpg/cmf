import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileFor, pagePaths } from "../scripts/build-search-index.mjs";

// netlify.toml publishes the whole repo, so anything new at the top level is a public web page unless it is blocked.
// Added something? If visitors need it, list it here. If not, block it in netlify.toml next to the others.
const PUBLIC = new Set([
  // pages and their folders
  "index.html", "quote.html", "community.html", "gone.html", "privacy.html", "terms.html", "sms.html", "tasks.html", "thank-you.html",
  "vgli-calculator.html", "sba-life-insurance.html", "policy-review.html",
  "agents", "art-appraisals", "card", "clients", "connect", "dashboard", "for", "insights", "investors", "launch", "media", "nick", "onboarding", "products", "research", "society",
  // what the pages load, and files people are sent
  "css", "js", "images", "ads", "data", "conrad.jpg", "denise.jpg", "nick.jpg", "og-brand.jpg", "og-image.jpg", "apple-touch-icon.png",
  "favicon-16x16.png", "favicon-192.png", "favicon-32x32.png", "favicon.ico", "favicon.svg", "CMF-Veteran-Life-Insurance-Guide.pdf",
  // read by search engines, assistants and domain checks
  ".well-known", "robots.txt", "sitemap.xml", "llms.txt", "google4c081a9f51eae254.html", "googleb1eff7e7e206f909.html",
]);

const root = join(__dirname, "..");
const rules = readFileSync(join(root, "netlify.toml"), "utf8").replace(/^\s*#.*$/gm, "").split("[[redirects]]").slice(1).map((block) => {
  const get = (key: string) => block.match(new RegExp(`^\\s*${key}\\s*=\\s*"?([^"\\n]+)"?`, "m"))?.[1] ?? "";
  return { from: get("from"), status: get("status"), force: get("force") };
});
// Without force, Netlify serves the file and ignores the rule.
const blocks = rules.filter((r) => r.status === "404" && r.force === "true").map((r) => r.from);
const isBlocked = (path: string) => blocks.some((b) => (b.endsWith("/*") ? path === b.slice(0, -2) || path.startsWith(b.slice(0, -1)) : path === b));

// Tracked files plus new ones not committed yet.
const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" })
  .split("\0").filter((f) => f && existsSync(join(root, f)));

describe("only the site is public", () => {
  it("every top-level file and folder is a known public one or blocked", () => {
    const undecided = [...new Set(files.filter((f) => !PUBLIC.has(f.split("/")[0]!) && !isBlocked(`/${f}`)).map((f) => f.split("/")[0]!))];
    expect(undecided, "block these in netlify.toml, or add them to PUBLIC in this test").toEqual([]);
  });

  it("blocks the source, config and docs by name", () => {
    for (const p of ["/README.md", "/CLAUDE.md", "/render.yaml", "/vitest.config.mts", "/tsconfig.json", "/netlify.toml", "/.env.example", "/.claude/launch.json",
      "/dealvet", "/dealvet/server/index.js", "/chatgpt-plugin/plugin.json", "/netlify/functions/lead.mjs", "/supabase/launch_schema.sql", "/package.json"])
      expect(isBlocked(p), p).toBe(true);
  });

  it("a source or notes file can't hide in a public folder", () => {
    const odd = files.filter((f) => PUBLIC.has(f.split("/")[0]!) && /\.(md|ts|tsx|mts|mjs|cjs|py|sh|sql|ya?ml|toml|gs|env|csv|log|xlsx|docx)$/i.test(f));
    expect(odd).toEqual([]);
  });

  it("blocks no real page or anything the pages use", () => {
    expect(files.filter((f) => PUBLIC.has(f.split("/")[0]!) && isBlocked(`/${f}`))).toEqual([]);
    for (const p of pagePaths()) {
      expect(isBlocked(p), p).toBe(false);
      expect(fileFor(p), `${p} has no file`).toBeTruthy();
    }
  });
});
