import type { LRParser } from "@lezer/lr";
import { parser as baseParser } from "./parser.js";
import type { ParserConfig } from "./dialect";
import { formulaTokens, formulaTokensFor } from "./tokens";

export const parser: LRParser = baseParser;

export function parserFor(config: ParserConfig): LRParser {
  return baseParser.configure({ tokenizers: [{ from: formulaTokens, to: formulaTokensFor(config) }] });
}
