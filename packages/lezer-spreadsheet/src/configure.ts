import {LRParser, ParserConfig} from "@lezer/lr"
import {FormulaConfig, resolveDialect} from "./dialect"
import {parser as generated} from "./parser.js"
import {tokensFor, trackerFor} from "./tokens"

/// The parser for
/// [`defaultDialect`](#lezer-spreadsheet.defaultDialect).
export const parser: LRParser = generated

/// The configuration that makes [`parser`](#lezer-spreadsheet.parser)
/// read formulas as `config` writes them. Throws a `RangeError` for a
/// config that [`resolveDialect`](#lezer-spreadsheet.resolveDialect)
/// rejects.
export function parserConfig(config: FormulaConfig): ParserConfig {
  let tokens = tokensFor(resolveDialect(config), config.referenceStyle == "R1C1")
  return {top: config.top ?? "CellContent", contextTracker: trackerFor(tokens)}
}

