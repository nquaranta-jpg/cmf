import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

// OpenAI's limits for submitting a plugin with one MCP server:
// https://developers.openai.com/plugins/deploy/submission-errors#final-directory-submission
const dir = new URL("../chatgpt-plugin/", import.meta.url);
const json = (f: string) => JSON.parse(readFileSync(new URL(f, dir), "utf8"));
const plugin = json("plugin.json");
const { interface: listing, review, publication } = plugin.extensions["com.openai"];
const servers = Object.values(json("mcp.json").mcpServers) as any[];
const TOOLS = ["get_quote_estimate", "quote_term_life", "start_application", "application_status", "book_consultation"];

describe("ChatGPT plugin package", () => {
  it("fits the listing limits", () => {
    expect(plugin.version).toMatch(/^\d+\.\d+\.\d+$/);
    for (const [text, max] of [[listing.displayName, 30], [listing.shortDescription, 30], [listing.developerName, 80]] as const) {
      expect(text).toMatch(/^\S.*$/);
      expect(text.length).toBeLessThanOrEqual(max);
    }
    expect(listing.longDescription.length).toBeLessThanOrEqual(4000);
    expect(listing.capabilities.length).toBeLessThanOrEqual(20);
    for (const c of listing.capabilities) expect(c.length).toBeLessThanOrEqual(120);
    expect(new Set(listing.defaultPrompt).size).toBe(listing.defaultPrompt.length);
    expect(listing.defaultPrompt.length).toBeLessThanOrEqual(3);
    for (const p of listing.defaultPrompt) expect(p.length).toBeLessThanOrEqual(128);
    for (const k of ["websiteURL", "supportURL", "privacyPolicyURL", "termsOfServiceURL"]) expect(listing[k]).toMatch(/^https:\/\//);
    for (const k of ["composerIcon", "composerIconDark", "logo", "logoDark"]) expect(existsSync(new URL(listing[k], dir))).toBe(true);
  });

  it("says how each server signs people in", () => {
    expect(servers).toHaveLength(1);
    for (const s of servers) expect(s.extensions["com.openai"].auth).toEqual({ type: "none" });
  });

  it("has exactly five cases that should work, covering every tool, three that should not, and release notes", () => {
    const { positive, negative } = review.test_cases;
    expect(positive).toHaveLength(5);
    expect(positive.map((c: any) => c.tools_triggered).sort()).toEqual([...TOOLS].sort());
    for (const c of positive) expect(c.description && c.prompt && c.expected_behavior).toBeTruthy();
    expect(negative).toHaveLength(3);
    for (const c of negative) expect(c.description && c.prompt).toBeTruthy();
    expect(publication.release_notes).toBeTruthy();
  });
});
