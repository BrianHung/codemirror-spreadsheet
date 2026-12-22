import type {Tree} from "@lezer/common"
import {FormulaProblem, lintFormula} from "codemirror-spreadsheet"
import {Dialect, englishLocale, excelDialect, FormulaConfig, googleSheetsDialect, numbersDialect, parser, parserConfig,
        resolveDialect} from "lezer-spreadsheet"
import {excelFunctions, googleSheetsFunctions, numbersFunctions} from "./functions"

/// A problem in a formula, as
/// [`lintFormula`](#codemirror-spreadsheet.lintFormula) finds it.
export interface Problem {
  /// Where the problem starts.
  from: number
  /// Where it ends.
  to: number
  /// What kind of problem it is. Kinds may be added in a minor
  /// version.
  kind: FormulaProblem["kind"]
  /// What is wrong, in English. For an `"unsupported"` problem, this
  /// names the app, as in `Not in Google Sheets`.
  message: string
}

/// Options for
/// [`checkFormula`](#spreadsheet-formula-check.checkFormula) and
/// [`analyzeFormula`](#spreadsheet-formula-check.analyzeFormula).
export interface CheckOptions {
  /// The app the formula is for. Defaults to `"excel"`.
  app?: "excel" | "googleSheets" | "numbers"
  /// How the formula is written: `"typed"`, the default, as in a
  /// cell, where text that doesn't start like a formula, as with `=`,
  /// is plain text, or `"xlsx"`, as an .xlsx file stores it, with
  /// English names and separators, without its `=`, and with `_xlfn.`
  /// before newer functions. The dialect's `translations` and
  /// separators don't apply to `"xlsx"`.
  format?: "typed" | "xlsx"
  /// The dialect your editor uses, such as a
  /// [`SpreadsheetDialect`](#codemirror-spreadsheet.SpreadsheetDialect)'s
  /// `spec`, read as
  /// [`resolveDialect`](#lezer-spreadsheet.resolveDialect) reads it
  /// over the app's dialect and functions. A spec doesn't name its
  /// app, so pass `app` with it, as in
  /// `{app: "googleSheets", dialect: GoogleSheets.spec}`. For a
  /// locale that writes `1,5`, spread
  /// [`commaDecimalSeparators`](#lezer-spreadsheet.commaDecimalSeparators)
  /// over it. It is read once, so pass a new object to change it.
  /// Defaults to the app's dialect.
  dialect?: Omit<FormulaConfig, "top">
}

const apps: Readonly<Record<string, {name: string, dialect: Dialect, functions: readonly string[]}>> = {
  excel: {name: "Excel", dialect: excelDialect, functions: excelFunctions},
  googleSheets: {name: "Google Sheets", dialect: googleSheetsDialect, functions: googleSheetsFunctions},
  numbers: {name: "Numbers", dialect: numbersDialect, functions: numbersFunctions}
}

// What an .xlsx file writes for `@` and `A1#`.
const xlsxFunctions = ["SINGLE", "ANCHORARRAY"]

interface Checker {
  config: FormulaConfig
  parser: typeof parser
  app: string
}

// By the dialect object, which is treated as immutable.
const checkers = new WeakMap<Omit<FormulaConfig, "top">, Map<string, Checker>>()
const noDialect: Omit<FormulaConfig, "top"> = {}

export function checker(options: CheckOptions): Checker {
  let {app = "excel", format = "typed", dialect = noDialect} = options
  let spec = Object.prototype.hasOwnProperty.call(apps, app) ? apps[app] : null
  if (!spec) throw new RangeError(`Unknown app '${app}'`)
  if (format != "typed" && format != "xlsx") throw new RangeError(`Unknown format '${format}'`)
  let xlsx = format == "xlsx", key = `${app}/${format}`, byKey = checkers.get(dialect)
  if (!byKey) checkers.set(dialect, byKey = new Map())
  let found = byKey.get(key)
  if (found) return found
  let resolved = resolveDialect(xlsx ? {...dialect, ...englishLocale} : dialect, {...spec.dialect, builtInFunctions: spec.functions})
  let listed = resolved.builtInFunctions
  let config: FormulaConfig = {
    ...resolved,
    builtInFunctions: listed && (xlsx ? [...listed, ...xlsxFunctions] : listed),
    functions: dialect.functions,
    referenceStyle: xlsx ? "A1" : dialect.referenceStyle,
    top: xlsx ? "Formula" : "CellContent"
  }
  byKey.set(key, found = {config, parser: parser.configure(parserConfig(config)), app: spec.name})
  return found
}

export function check(formula: string, {config, parser, app}: Checker, tree: Tree = parser.parse(formula)): Problem[] {
  return lintFormula(tree, formula, config).map(({from, to, kind, phrase, argument}) =>
    ({from, to, kind, message: kind == "unsupported" ? `Not in ${app}` : phrase.replace("$", () => argument ?? "")}))
}

/// Checks a formula's syntax for an app, without evaluating it, and
/// lists its problems in order. Throws a `RangeError` for an unknown
/// app or format, or a dialect that can't be read.
export function checkFormula(formula: string, options: CheckOptions = {}): Problem[] {
  return check(formula, checker(options))
}
