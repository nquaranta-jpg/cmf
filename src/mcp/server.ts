// Builds a fresh McpServer with CMF's tools registered: get_quote_estimate and book_consultation
// run here; quote_term_life, start_application and application_status are forwarded to Nya. Called once per
// request by the Netlify function (stateless mode) and directly by tests.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  AGENCY_NAME,
  BOOK_TOOL_DESCRIPTION,
  BOOK_TOOL_TITLE,
  NYA_QUOTE_TOOL_DESCRIPTION,
  NYA_QUOTE_TOOL_TITLE,
  NYA_START_TOOL_DESCRIPTION,
  NYA_START_TOOL_TITLE,
  NYA_STATUS_TOOL_DESCRIPTION,
  NYA_STATUS_TOOL_TITLE,
  QUOTE_TOOL_DESCRIPTION,
  QUOTE_TOOL_TITLE,
} from "./config/copy.js";
import { getQuoteEstimate, quoteInputShape, type QuoteDeps } from "./tools/quote.js";
import { bookConsultation, bookInputShape, type BookDeps } from "./tools/book.js";
import { callNya, nyaQuoteShape, nyaStartShape, nyaStatusShape, type NyaDeps, type NyaTool } from "./tools/nya.js";

export const SERVER_NAME = "crown-merchant-financial";
export const SERVER_VERSION = "1.0.0";

export type ServerDeps = { quote?: QuoteDeps; book?: BookDeps; nya?: NyaDeps; log?: (entry: Record<string, unknown>) => void };

/** Logs tool name, status, state, and latency only. Never PII, never the secret. */
function defaultLog(entry: Record<string, unknown>) {
  console.log(JSON.stringify({ src: "mcp", ...entry }));
}

function okResult(payload: unknown): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload as Record<string, unknown>,
  };
}

function errResult(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}

export function createMcpServer(deps: ServerDeps = {}): McpServer {
  const log = deps.log ?? defaultLog;
  const server = new McpServer(
    { name: SERVER_NAME, title: AGENCY_NAME, version: SERVER_VERSION },
    { capabilities: { tools: {} } },
  );

  server.registerTool(
    "get_quote_estimate",
    {
      title: QUOTE_TOOL_TITLE,
      description: QUOTE_TOOL_DESCRIPTION,
      inputSchema: quoteInputShape,
      annotations: { title: QUOTE_TOOL_TITLE, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      const t0 = Date.now();
      const out = getQuoteEstimate(args, deps.quote);
      const status = "error" in out ? "validation_error" : out.result.status;
      const state = "error" in out ? undefined : out.result.inputs_echo.state;
      log({ tool: "get_quote_estimate", status, state, ms: Date.now() - t0 });
      return "error" in out ? errResult(out.error) : okResult(out.result);
    },
  );

  server.registerTool(
    "book_consultation",
    {
      title: BOOK_TOOL_TITLE,
      description: BOOK_TOOL_DESCRIPTION,
      inputSchema: bookInputShape,
      annotations: { title: BOOK_TOOL_TITLE, readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      const t0 = Date.now();
      const out = await bookConsultation(args, deps.book);
      const status = "error" in out ? "validation_error" : out.result.status;
      const state = typeof (args as { state?: unknown })?.state === "string" ? String((args as { state: string }).state).toUpperCase().slice(0, 2) : undefined;
      log({ tool: "book_consultation", status, state, ms: Date.now() - t0 });
      return "error" in out ? errResult(out.error) : okResult(out.result);
    },
  );

  // Nya tools: the SDK parses arguments against these shapes first, so only listed keys are
  // forwarded. Logs carry the tool name, ok or error, and timing only.
  const forward = (tool: NyaTool) => async (args: unknown) => {
    const t0 = Date.now();
    const res = await callNya(tool, args, deps.nya);
    log({ tool, status: res.isError ? "error" : "ok", ms: Date.now() - t0 });
    return res;
  };

  server.registerTool(
    "quote_term_life",
    {
      title: NYA_QUOTE_TOOL_TITLE,
      description: NYA_QUOTE_TOOL_DESCRIPTION,
      inputSchema: nyaQuoteShape,
      // Not idempotent: Nya keeps an anonymous record of each quote.
      annotations: { title: NYA_QUOTE_TOOL_TITLE, readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    forward("quote_term_life"),
  );

  server.registerTool(
    "start_application",
    {
      title: NYA_START_TOOL_TITLE,
      description: NYA_START_TOOL_DESCRIPTION,
      inputSchema: nyaStartShape,
      annotations: { title: NYA_START_TOOL_TITLE, readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    forward("start_application"),
  );

  server.registerTool(
    "application_status",
    {
      title: NYA_STATUS_TOOL_TITLE,
      description: NYA_STATUS_TOOL_DESCRIPTION,
      inputSchema: nyaStatusShape,
      annotations: { title: NYA_STATUS_TOOL_TITLE, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    forward("application_status"),
  );

  return server;
}
