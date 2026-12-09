import { createClaudeParser } from "./claude-parser";
import { rulesParser } from "./rules-parser";
import type { OrderParser } from "./types";

let cached: OrderParser | null = null;

/** Claude when ANTHROPIC_API_KEY is set, otherwise the offline rules parser. */
export function getParser(): OrderParser {
  if (cached) return cached;
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  cached = key ? createClaudeParser({ apiKey: key, model: process.env.AI_MODEL?.trim() }) : rulesParser;
  return cached;
}

export { handleMessage } from "./agent";
export type * from "./types";
