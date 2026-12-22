#!/usr/bin/env node
import {readFileSync} from "node:fs"
import {parseArgs} from "node:util"
import width from "fast-string-width"
import {analyzeFormula, checkFormula, checkWorkbook} from "../dist/index.js"
import {separatorDialect, serve} from "./mcp.js"

const usage = `Usage: spreadsheet-formula-check [--json] book.xlsx... [--app excel|googleSheets|numbers]
       spreadsheet-formula-check [--json] [--analyze] --formula "=SUM(A1:A3)"
                                 [--app excel|googleSheets|numbers] [--decimal-separator .|,]
       spreadsheet-formula-check --mcp`

/** @param {string} message @returns {never} */
function fail(message) {
  process.stderr.write(`${message}\n`)
  process.exit(2)
}

/** @param {string} formula @param {readonly import("../dist/index.js").Problem[]} problems */
function show(formula, problems) {
  let lines = [`  ${formula}`]
  for (let {from, to, kind, message} of problems) {
    let column = width(formula.slice(0, from)), length = width(formula.slice(from, to))
    lines.push(`  ${" ".repeat(column)}${"^".repeat(Math.max(1, length))} ${kind}: ${message}`)
  }
  return lines.join("\n")
}

/** @param {import("../dist/index.js").FormulaAnalysis} result */
function summary({functions, references, constants, functionDepth}) {
  return "Functions: " + (functions.join(", ") || "none") +
    "\nReferences: " + (references.join(", ") || "none") +
    "\nConstants: " + (constants.join(", ") || "none") +
    "\nFunction depth: " + functionDepth
}

/** @template T @param {() => T} f @returns {T} */
function attempt(f) {
  try {
    return f()
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e))
  }
}

let {values, positionals} = attempt(() => parseArgs({allowPositionals: true, options: {
  formula: {type: "string"}, app: {type: "string"}, "decimal-separator": {type: "string"},
  analyze: {type: "boolean"}, json: {type: "boolean"}, mcp: {type: "boolean"}, help: {type: "boolean", short: "h"}
}}))

let app = /** @type {import("../dist/index.js").CheckOptions["app"]} */ (values.app)
if (values.help) {
  console.log(usage)
} else if (values.analyze && (values.formula == null || positionals.length || values.mcp)) {
  fail(usage)
} else if (values.mcp) {
  serve()
} else if (values.formula != null && !positionals.length) {
  let formula = values.formula
  let run = values.analyze ? analyzeFormula : checkFormula
  let result = attempt(() => run(formula, {
    app, dialect: separatorDialect(values["decimal-separator"])
  }))
  let problems = Array.isArray(result) ? result : result.problems
  if (values.json) console.log(JSON.stringify(result))
  else {
    if (!Array.isArray(result)) console.log(summary(result))
    console.log(problems.length ? show(formula, problems) : "No problems")
  }
  process.exitCode = problems.length ? 1 : 0
} else if (positionals.length && values.formula == null && !values["decimal-separator"]) {
  let unread = false
  let found = positionals.flatMap(file => {
    try {
      return checkWorkbook(readFileSync(file), {app}).map(cell => ({file, ...cell}))
    } catch (e) {
      process.stderr.write(`${file}: ${e instanceof Error ? e.message : String(e)}\n`)
      unread = true
      return []
    }
  })
  if (values.json) console.log(JSON.stringify(found))
  else if (!found.length && !unread) console.log("No problems")
  else for (let {file, sheet, cell, formula, problems} of found) console.log(`${file} ${sheet}!${cell}\n${show(formula, problems)}`)
  process.exitCode = unread ? 2 : found.length ? 1 : 0
} else {
  fail(usage)
}
