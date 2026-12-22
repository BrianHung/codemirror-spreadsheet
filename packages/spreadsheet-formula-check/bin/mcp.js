import {readFileSync} from "node:fs"
import {createInterface} from "node:readline"
import {commaDecimalSeparators} from "lezer-spreadsheet"
import {analyzeFormula, checkFormula, checkWorkbook} from "../dist/index.js"

const {version} = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))

// The revisions that open with `initialize`, newest first.
const protocolVersions = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"]

const formulaInput = {
  type: "object",
  properties: {
    formula: {type: "string", description: "The formula, as typed into a cell, such as =SUM(A1:A3)"},
    app: {type: "string", enum: ["excel", "googleSheets", "numbers"], description: "Defaults to excel"},
    decimalSeparator: {type: "string", enum: [".", ","],
                       description: "Defaults to '.'. ',' for locales that write 1,5 and separate arguments with ;"}
  },
  required: ["formula"]
}

const tools = [{
  name: "check_formula",
  description: "Check a spreadsheet formula's syntax without evaluating it. Returns its problems, each " +
    "with offsets into the formula, a kind and a message, or [] when the app would take it.",
  inputSchema: formulaInput
}, {
  name: "check_workbook",
  description: "Check every formula in an .xlsx file without evaluating it. Returns the cells whose " +
    "formulas have problems, or [] when there are none.",
  inputSchema: {
    type: "object",
    properties: {
      path: {type: "string", description: "The .xlsx file's path"},
      app: formulaInput.properties.app
    },
    required: ["path"]
  }
}, {
  name: "analyze_formula",
  description: "List called functions, explicit references, constants, maximum function nesting depth and " +
    "problems in one formula, without evaluating it. Lists keep repeated occurrences in source order.",
  inputSchema: formulaInput
}]

/**
 * The dialect of a decimal separator, "." or ",".
 * @param {unknown} separator
 */
export function separatorDialect(separator) {
  if (separator == null || separator == ".") return undefined
  if (separator == ",") return commaDecimalSeparators
  throw new RangeError(`Unknown decimal separator '${separator}'`)
}

/** @param {string} name @param {any} args */
function call(name, args) {
  let text = (/** @type {string} */ key) => {
    if (typeof args?.[key] != "string") throw new Error(`'${key}' must be a string`)
    return args[key]
  }
  let app = args.app
  if (app !== undefined && typeof app != "string") throw new Error("'app' must be a string")
  if (name == "check_formula" || name == "analyze_formula") {
    let run = name == "analyze_formula" ? analyzeFormula : checkFormula
    let dialect = args.decimalSeparator === undefined ? undefined : separatorDialect(text("decimalSeparator"))
    return run(text("formula"), {app, dialect})
  }
  if (name == "check_workbook") return checkWorkbook(readFileSync(text("path")), {app})
  throw new Error(`Unknown tool '${name}'`)
}

/** @param {any} message @param {string} protocolVersion */
function answer(message, protocolVersion) {
  let {method, params} = message
  if (method == "initialize") {
    return {protocolVersion,
            capabilities: {tools: {}}, serverInfo: {name: "spreadsheet-formula-check", version}}
  }
  if (method == "ping") return {}
  if (method == "tools/list") return {tools}
  if (method == "tools/call") {
    try {
      let value = call(params?.name, params?.arguments ?? {})
      let content = [{type: "text", text: JSON.stringify(value)}]
      return params.name == "analyze_formula" && protocolVersion >= "2025-06-18"
        ? {content, structuredContent: value} : {content}
    } catch (e) {
      return {content: [{type: "text", text: e instanceof Error ? e.message : String(e)}], isError: true}
    }
  }
  return null
}

/** @param {any} message */
function send(message) {
  process.stdout.write(`${JSON.stringify({jsonrpc: "2.0", ...message})}\n`)
}

/// Serves the tools over stdio, as newline-delimited JSON-RPC.
export function serve() {
  let protocolVersion = protocolVersions[0]
  createInterface({input: process.stdin}).on("line", line => {
    if (!line.trim()) return
    let message
    try {
      message = JSON.parse(line)
    } catch {
      return send({id: null, error: {code: -32700, message: "Parse error"}})
    }
    if (!message || message.jsonrpc != "2.0" || typeof message.method != "string")
      return send({id: null, error: {code: -32600, message: "Invalid request"}})
    if (message.id == null) return
    if (message.method == "initialize") {
      let asked = message.params?.protocolVersion
      protocolVersion = protocolVersions.includes(asked) ? asked : protocolVersions[0]
    }
    let result = answer(message, protocolVersion)
    send(result ? {id: message.id, result} : {id: message.id, error: {code: -32601, message: "Method not found"}})
  })
}
