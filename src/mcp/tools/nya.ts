// quote_term_life, start_application and application_status: forwarded to Nya, CMF's term life
// app (apply.crownmerchantfinancial.com), which prices from carrier rate tables and runs the
// application. Nya validates every call strictly and enforces what an assistant may carry; this
// side only passes the call through and fails closed.
//
// The input shapes here are lenient on ranges so Nya can answer with its own plain-English
// message. Keys that aren't listed are dropped by the SDK before anything is forwarded, so a
// Social Security number, height, weight, health or nicotine answer, or bank detail never leaves
// this server. No tool asks for health or tobacco: the applicant answers those inside Nya.

import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { MSG_NYA_UNAVAILABLE } from "../config/copy.js";

export const NYA_TIMEOUT_MS = 15000;
export const NYA_DEFAULT_URL = "https://apply.crownmerchantfinancial.com/api/mcp";
export const NYA_TOOLS = ["quote_term_life", "start_application", "application_status"] as const;
export type NyaTool = (typeof NYA_TOOLS)[number];

export type NyaDeps = {
  /** Names the platform in Nya's growth numbers, like cmf-chatgpt. */
  client?: string;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  /** Test hook. Defaults to NYA_TIMEOUT_MS. */
  timeoutMs?: number;
};

const RELATIONSHIPS = ["Spouse", "Child", "Parent", "Partner", "Sibling", "Other"] as const;

// No health, tobacco or nicotine field anywhere: the person answers those privately inside Nya,
// never through an assistant.
const quoteFields = {
  sex: z.enum(["male", "female"]).describe("Sex at birth, as the insurance company prices it."),
  state: z.string().describe("Two-letter US state code where the person lives, for example IL."),
  coverage: z
    .number()
    .describe("Coverage in whole dollars, one of 50000, 100000, 150000, 200000, 250000, 300000, 400000, 500000, 750000, 1000000, 1500000, 2000000."),
  term: z.number().describe("Years the price stays level: 10, 15, 20, 25, or 30."),
};

export const nyaQuoteShape = {
  age: z.number().describe("Age at last birthday, 18 to 80."),
  ...quoteFields,
};

const beneficiary = z.object({
  full_name: z.string().describe("Their first and last name."),
  relationship: z.enum(RELATIONSHIPS).describe("How they're related to the applicant."),
});

export const nyaStartShape = {
  carrier_id: z.string().describe("The carrier_id of a priced result from quote_term_life."),
  quote: z
    .object(quoteFields)
    .describe("The same sex, state, coverage and term used for the quote, without age: the age comes from the date of birth."),
  applicant: z
    .object({
      first_name: z.string(),
      last_name: z.string(),
      date_of_birth: z.string().describe("YYYY-MM-DD."),
      email: z.string().describe("The applicant's email. They get one link here to confirm it's them and finish."),
      mobile_phone: z.string().optional().describe("Optional. US mobile number."),
      street: z.string(),
      city: z.string(),
      zip: z.string().describe("Five-digit ZIP code."),
    })
    .describe(
      "The person applying, who is also the insured, owner and payer. Only the person you're helping, never someone else. Never ask about or include health, tobacco, nicotine, height, weight, Social Security number or payment details: the applicant answers those privately in Nya.",
    ),
  beneficiaries: z.object({
    primary: beneficiary,
    contingent: beneficiary.optional().describe("Optional."),
  }),
  applicant_asked_for_link: z
    .boolean()
    .describe("True only if the person asked you to start this application and to have a link emailed to them. Never start one without asking."),
};

export const nyaStatusShape = {
  status_token: z.string().describe("The status_token start_application returned."),
};

/** Which platform is calling, from its user agent, for Nya's counts by source. */
export function nyaClientFor(userAgent: string | null): string {
  const ua = userAgent ?? "";
  if (/openai|chatgpt/i.test(ua)) return "cmf-chatgpt";
  if (/muse|meta|facebook/i.test(ua)) return "cmf-muse";
  if (/claude|anthropic/i.test(ua)) return "cmf-claude";
  return "cmf";
}

const unavailable = (): CallToolResult => ({ isError: true, content: [{ type: "text", text: MSG_NYA_UNAVAILABLE }] });

type NyaContent = { type: string; text?: string };
type NyaRpc = { result?: { content?: NyaContent[]; structuredContent?: Record<string, unknown>; isError?: boolean } };

/** Reads a JSON-RPC response sent either as plain JSON or as a short SSE stream. */
async function readRpc(res: Response): Promise<NyaRpc | null> {
  const raw = await res.text();
  if (/text\/event-stream/i.test(res.headers.get("content-type") ?? "")) {
    const data = raw
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim())
      .filter(Boolean);
    return data.length ? (JSON.parse(data[data.length - 1]) as NyaRpc) : null;
  }
  return JSON.parse(raw) as NyaRpc;
}

/** Calls one Nya tool and returns its result unchanged. Any failure on the way is a plain error. */
export async function callNya(tool: NyaTool, args: unknown, deps: NyaDeps = {}): Promise<CallToolResult> {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const client = /^[a-z0-9-]{2,32}$/.test(deps.client ?? "") ? deps.client! : "cmf";
  const base = (env.NYA_MCP_URL || NYA_DEFAULT_URL).replace(/\/+$/, "");
  try {
    const res = await fetchImpl(`${base}/${client}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args ?? {} } }),
      signal: AbortSignal.timeout(deps.timeoutMs ?? NYA_TIMEOUT_MS),
    });
    if (!res.ok) return unavailable();
    const r = (await readRpc(res))?.result;
    const text = (r?.content ?? []).filter((c) => c?.type === "text" && typeof c.text === "string").map((c) => ({ type: "text" as const, text: c.text! }));
    if (!r || text.length === 0) return unavailable();
    return { content: text, ...(r.structuredContent && typeof r.structuredContent === "object" ? { structuredContent: r.structuredContent } : {}), isError: r.isError === true };
  } catch {
    return unavailable();
  }
}
