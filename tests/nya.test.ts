import { afterEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "../src/mcp/server.js";
import { MSG_NYA_UNAVAILABLE } from "../src/mcp/config/copy.js";
import { callNya, NYA_DEFAULT_URL, nyaClientFor } from "../src/mcp/tools/nya.js";
import handler from "../netlify/functions/mcp.js";
import { resetRateLimits } from "../src/mcp/lib/rateLimit.js";
import { fakeFetch } from "./helpers.js";

const NYA_RESULT = {
  content: [{ type: "text", text: "Monthly prices for $500,000 of 20-year term." }],
  structuredContent: { results: [{ carrier_id: "c1", monthly: { from: 21.5, to: 38.2 }, nicotine: { from: 61, to: 94 } }], results_url: "https://apply.crownmerchantfinancial.com/r/abc" },
  isError: false,
};
const rpc = (result: unknown) => ({ jsonrpc: "2.0", id: 1, result });
const NO_ENV = {} as NodeJS.ProcessEnv;

const quoteArgs = () => ({ age: 38, sex: "female", state: "IL", coverage: 500000, term: 20 });
const startArgs = () => ({
  carrier_id: "c1",
  quote: { sex: "female", state: "IL", coverage: 500000, term: 20 },
  applicant: {
    first_name: "Test",
    last_name: "Person",
    date_of_birth: "1988-04-02",
    email: "test@example.com",
    mobile_phone: "312-555-0142",
    street: "1 Main St",
    city: "Chicago",
    zip: "60615",
  },
  beneficiaries: { primary: { full_name: "Alex Person", relationship: "Spouse" } },
  applicant_asked_for_link: true,
});

async function connected(fetchImpl: typeof fetch, logs: Record<string, unknown>[] = [], client = "cmf-chatgpt") {
  const server = createMcpServer({ nya: { client, env: NO_ENV, fetchImpl }, log: (e) => logs.push(e) });
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  await server.connect(serverT);
  const c = new Client({ name: "test", version: "0.0.0" });
  await c.connect(clientT);
  return c;
}

describe("callNya", () => {
  it("forwards a tools/call to Nya's production URL for the client and returns the result unchanged", async () => {
    const f = fakeFetch(rpc(NYA_RESULT));
    const res = await callNya("quote_term_life", quoteArgs(), { client: "cmf-muse", env: NO_ENV, fetchImpl: f.fn });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0].url).toBe(`${NYA_DEFAULT_URL}/cmf-muse`);
    expect(f.calls[0].body).toEqual({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "quote_term_life", arguments: quoteArgs() } });
    expect(res).toEqual(NYA_RESULT);
  });

  it("uses NYA_MCP_URL when set and falls back to the cmf client for a bad client name", async () => {
    const f = fakeFetch(rpc(NYA_RESULT));
    await callNya("application_status", { status_token: "t" }, { client: "../etc", env: { NYA_MCP_URL: "https://nya.test/api/mcp/" } as NodeJS.ProcessEnv, fetchImpl: f.fn });
    expect(f.calls[0].url).toBe("https://nya.test/api/mcp/cmf");
  });

  it("passes Nya's own tool errors through unchanged", async () => {
    const err = { content: [{ type: "text", text: "Coverage must be one of the listed amounts." }], isError: true };
    const res = await callNya("quote_term_life", { ...quoteArgs(), coverage: 123 }, { env: NO_ENV, fetchImpl: fakeFetch(rpc(err)).fn });
    expect(res).toEqual(err);
  });

  it("reads a result sent as an SSE stream", async () => {
    const fn = (async () =>
      new Response(`event: message\ndata: ${JSON.stringify(rpc(NYA_RESULT))}\n\n`, { status: 200, headers: { "Content-Type": "text/event-stream" } })) as unknown as typeof fetch;
    expect(await callNya("quote_term_life", quoteArgs(), { env: NO_ENV, fetchImpl: fn })).toEqual(NYA_RESULT);
  });

  const unavailable = { isError: true, content: [{ type: "text", text: MSG_NYA_UNAVAILABLE }] };
  it("fails closed on an HTTP error", async () => {
    expect(await callNya("quote_term_life", quoteArgs(), { env: NO_ENV, fetchImpl: fakeFetch(rpc(NYA_RESULT), { status: 502 }).fn })).toEqual(unavailable);
  });
  it("fails closed on a network error", async () => {
    expect(await callNya("quote_term_life", quoteArgs(), { env: NO_ENV, fetchImpl: fakeFetch({}, { throws: true }).fn })).toEqual(unavailable);
  });
  it("fails closed on a timeout", async () => {
    const f = fakeFetch(rpc(NYA_RESULT), { delayMs: 1000 });
    expect(await callNya("quote_term_life", quoteArgs(), { env: NO_ENV, fetchImpl: f.fn, timeoutMs: 20 })).toEqual(unavailable);
  });
  it("fails closed on a JSON-RPC error", async () => {
    const f = fakeFetch({ jsonrpc: "2.0", id: 1, error: { code: -32602, message: "Invalid params" } });
    expect(await callNya("start_application", startArgs(), { env: NO_ENV, fetchImpl: f.fn })).toEqual(unavailable);
  });
  it("fails closed on a body that isn't JSON or has no text content", async () => {
    const notJson = (async () => new Response("<html>oops</html>", { status: 200 })) as unknown as typeof fetch;
    expect(await callNya("quote_term_life", quoteArgs(), { env: NO_ENV, fetchImpl: notJson })).toEqual(unavailable);
    expect(await callNya("quote_term_life", quoteArgs(), { env: NO_ENV, fetchImpl: fakeFetch(rpc({ content: [] })).fn })).toEqual(unavailable);
  });
});

describe("Nya tools through the MCP server", () => {
  it("lists the three tools with no health, tobacco or nicotine field", async () => {
    const c = await connected(fakeFetch(rpc(NYA_RESULT)).fn);
    const { tools } = await c.listTools();
    for (const name of ["quote_term_life", "start_application", "application_status"]) {
      const t = tools.find((x) => x.name === name)!;
      expect(t).toBeDefined();
      expect(JSON.stringify(t.inputSchema.properties)).not.toMatch(/"(nicotine|tobacco|health_class|health|ssn|height_in|weight_lb)"/);
    }
    const q = tools.find((x) => x.name === "quote_term_life")!;
    expect(q.inputSchema.required).toEqual(expect.arrayContaining(["age", "sex", "state", "coverage", "term"]));
  });

  it("forwards the call and returns Nya's result, logging only tool, status and timing", async () => {
    const f = fakeFetch(rpc(NYA_RESULT));
    const logs: Record<string, unknown>[] = [];
    const c = await connected(f.fn, logs);
    const res = await c.callTool({ name: "start_application", arguments: startArgs() });
    expect(res.content).toEqual(NYA_RESULT.content);
    expect(res.structuredContent).toEqual(NYA_RESULT.structuredContent);
    expect(f.calls[0].url).toBe(`${NYA_DEFAULT_URL}/cmf-chatgpt`);
    expect((f.calls[0].body as { params: { arguments: unknown } }).params.arguments).toEqual(startArgs());
    expect(logs).toEqual([{ tool: "start_application", status: "ok", ms: expect.any(Number) }]);
  });

  it("drops unknown keys (SSN, height, nicotine, health class) before forwarding", async () => {
    const f = fakeFetch(rpc(NYA_RESULT));
    const c = await connected(f.fn);
    const extra = { ssn: "123-45-6789", height_in: 70, nicotine: false, health_class: "excellent" };
    await c.callTool({ name: "quote_term_life", arguments: { ...quoteArgs(), ...extra } });
    const s = startArgs();
    await c.callTool({
      name: "start_application",
      arguments: { ...s, ...extra, quote: { ...s.quote, ...extra }, applicant: { ...s.applicant, ...extra }, beneficiaries: { primary: { ...s.beneficiaries.primary, ...extra } } },
    });
    await c.callTool({ name: "application_status", arguments: { status_token: "tok", ...extra } });
    expect(f.calls).toHaveLength(3);
    expect((f.calls[0].body as { params: { arguments: unknown } }).params.arguments).toEqual(quoteArgs());
    expect((f.calls[1].body as { params: { arguments: unknown } }).params.arguments).toEqual(startArgs());
    expect((f.calls[2].body as { params: { arguments: unknown } }).params.arguments).toEqual({ status_token: "tok" });
    const sent = JSON.stringify(f.calls.map((x) => x.body));
    expect(sent).not.toMatch(/ssn|123-45-6789|height_in|nicotine|health_class/);
  });

  it("logs an error status when Nya is down", async () => {
    const logs: Record<string, unknown>[] = [];
    const c = await connected(fakeFetch({}, { throws: true }).fn, logs);
    const res = await c.callTool({ name: "application_status", arguments: { status_token: "tok" } });
    expect(res.isError).toBe(true);
    expect(logs).toEqual([{ tool: "application_status", status: "error", ms: expect.any(Number) }]);
  });
});

describe("nyaClientFor", () => {
  it("maps user agents to Nya client names", () => {
    expect(nyaClientFor("openai-mcp/1.0.0")).toBe("cmf-chatgpt");
    expect(nyaClientFor("Mozilla/5.0 ChatGPT-User")).toBe("cmf-chatgpt");
    expect(nyaClientFor("Meta-Muse/2")).toBe("cmf-muse");
    expect(nyaClientFor("facebookexternalagent")).toBe("cmf-muse");
    expect(nyaClientFor("Claude-User/1.0")).toBe("cmf-claude");
    expect(nyaClientFor("anthropic-mcp")).toBe("cmf-claude");
    expect(nyaClientFor("curl/8.0")).toBe("cmf");
    expect(nyaClientFor(null)).toBe("cmf");
  });
});

describe("Netlify handler with Nya tools", () => {
  afterEach(() => vi.unstubAllGlobals());
  const post = (body: unknown, ip: string, headers: Record<string, string> = {}) =>
    handler(new Request("https://crownmerchantfinancial.com/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json", ...headers }, body: JSON.stringify(body) }), { ip });

  it("passes the platform from the user agent to Nya", async () => {
    resetRateLimits();
    const f = fakeFetch(rpc(NYA_RESULT));
    vi.stubGlobal("fetch", f.fn);
    const res = await post({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "quote_term_life", arguments: quoteArgs() } }, "203.0.113.20", { "User-Agent": "openai-mcp/1.0.0" });
    expect(res.status).toBe(200);
    expect((await res.json()).result.structuredContent).toEqual(NYA_RESULT.structuredContent);
    expect(f.calls[0].url).toBe(`${process.env.NYA_MCP_URL || NYA_DEFAULT_URL}/cmf-chatgpt`);
  });

  it("start_application has its own limit (20 per 10 minutes per IP), separate from booking", async () => {
    resetRateLimits();
    vi.stubGlobal("fetch", fakeFetch(rpc(NYA_RESULT)).fn);
    const call = () => post({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "start_application", arguments: startArgs() } }, "203.0.113.21");
    for (let i = 0; i < 20; i++) expect((await call()).status).toBe(200);
    expect((await call()).status).toBe(429);
  });

  it("quote_term_life uses the quote limit (30 per 10 minutes per IP)", async () => {
    resetRateLimits();
    vi.stubGlobal("fetch", fakeFetch(rpc(NYA_RESULT)).fn);
    const call = () => post({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "quote_term_life", arguments: quoteArgs() } }, "203.0.113.22");
    for (let i = 0; i < 30; i++) expect((await call()).status).toBe(200);
    expect((await call()).status).toBe(429);
  });
});
