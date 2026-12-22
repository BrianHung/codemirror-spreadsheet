import {EditorState} from "@codemirror/state"
import {SyntaxNode, SyntaxNodeRef, Tree} from "@lezer/common"
import {defaultDialect, Dialect, englishName, FormulaConfig, foldName, parseEnd, r1c1Shaped, resolveDialect, spellings,
        translator} from "lezer-spreadsheet"
import {formulaTree, getSpreadsheetDialect} from "./dialect"
import {isInScope} from "./scope"
import {callees, cellNodes, closersOf, errorTokens, openSyntax} from "./syntax"

/// A problem [`lintFormula`](#codemirror-spreadsheet.lintFormula) finds in
/// a formula.
export interface FormulaProblem {
  /// Where the problem starts.
  from: number
  /// Where it ends.
  to: number
  /// `"syntax"` for text that reads as no formula, `"unfinished"` for
  /// a formula cut short, such as by an open bracket or string or a
  /// trailing operator, `"unsupported"` for syntax the dialect lacks,
  /// as [`dialectLacks`](#codemirror-spreadsheet.dialectLacks) tells, and
  /// `"unknownFunction"` for a call of a name not among the dialect's
  /// `builtInFunctions`, when it lists them, or its `functions`.
  /// Kinds may be added in a minor version.
  kind: "syntax" | "unfinished" | "unsupported" | "unknownFunction"
  /// What is wrong, in English, with `$` where `argument` goes, to
  /// pass to [`EditorState.phrase`](#state.EditorState.phrase), as in
  /// `Unknown function "$"`.
  phrase: string
  /// The text the phrase quotes, or null.
  argument: string | null
}

const needsOperand = new Set(["=", "ArithOp", "CompareOp", "ConcatOp", "@", ":", "!", "RowSeparator"])

const functionNames = new Set(callees)

const MaxQuotedLength = 20

function shortened(text: string): string {
  return text.length > MaxQuotedLength ? `${text.slice(0, MaxQuotedLength)}…` : text
}

function endsCutShort(last: SyntaxNode): boolean {
  return needsOperand.has(last.name) || last.name == "Separator" && last.parent?.name == "ArrayConstant"
}

// The tokenizer reads a number or an error to the end of its word, any word after `$` as a cell, and
// any name in R1C1 brackets, so lint checks each as a reader of its own kind would. R1C1 cells, rows
// and columns are checked for shape alone, since lint knows no cell their offsets count from.
function misread(config: FormulaConfig, dialect: Dialect): (node: SyntaxNode, text: string) => boolean {
  let decimal = dialect.decimalSeparator == "." ? "\\." : ","
  let number = new RegExp(`^(?:\\d+(?:${decimal}\\d*)?|${decimal}\\d+)(?:e[+-]?\\d+)?$`, "i")
  let errors = spellings(dialect.errors, translator(dialect))
  let r1c1 = config.referenceStyle == "R1C1"
  return (node, text) => node.name == "Number" ? !number.test(text)
    : node.name == "Error" ? !errors.has(foldName(text))
    : cellNodes.has(node.name) && !(r1c1 ? r1c1Shaped(node.name, text) : parseEnd(text, dialect))
}

// Reference functions and `LAMBDA` are read as functions whether or not the dialect lists them.
// The functions an app defines or knows are never unknown.
function unlisted(config: FormulaConfig, dialect: Dialect): ((node: SyntaxNode, text: string) => boolean) | null {
  let list = dialect.builtInFunctions
  if (!list) return null
  let translate = translator(dialect)
  let known = spellings([...list, ...(config.functions ?? []).map(fn => fn.name)], translate)
  return (node, text) => functionNames.has(node.name) && !known.has(englishName(text, translate)) &&
    !/^_xll\./i.test(text)
}

type Report = (node: {from: number, to: number}, kind: FormulaProblem["kind"], phrase: string,
               argument?: string | null) => void

// Visits the tokens outside error nodes, which report themselves.
function eachToken(tree: Tree, f: (node: SyntaxNode) => void, onError?: (node: SyntaxNode) => void) {
  tree.iterate({
    enter: ({node}) => {
      if (node.type.isError) {
        onError?.(node)
        return false
      }
      if (!node.firstChild && node.to > node.from) f(node)
      return true
    }
  })
}

type Feature = {[Field in keyof Dialect]: Dialect[Field] extends boolean ? Field : never}[keyof Dialect]

function lacks(config: FormulaConfig, feature: Feature): boolean {
  return !(config[feature] ?? defaultDialect[feature])
}

const constants = new Set(["Number", "String", "Boolean", ...errorTokens])

function isConstant(node: SyntaxNode): boolean {
  return constants.has(node.name) ||
    node.name == "UnaryExpression" && node.firstChild!.name != "@" && node.lastChild!.name == "Number"
}

// A call may give a reference.
function givesReference(node: SyntaxNode): boolean {
  return node.type.is("Reference") || node.name == "FunctionCall"
}

/// Whether the node is syntax the dialect lacks, such as `A1#` in
/// Google Sheets or `{A1}` in Excel. `read` gives the text between
/// two positions.
export function dialectLacks(node: SyntaxNodeRef, read: (from: number, to: number) => string,
                             config: FormulaConfig): boolean {
  let inner = node.node, operands = () => inner.getChildren("Expression")
  switch (node.name) {
    // A range of sheets is a node for each kind of sheet name.
    case "SheetRange": return lacks(config, "sheetRanges")
    case "UnionReference": case "IntersectionReference":
      return lacks(config, "referenceOperators") || !operands().every(givesReference)
    case "SpillReference":
      return lacks(config, "referenceOperators") || !givesReference(inner.firstChild!) ||
        inner.firstChild!.name == "SpillReference"
    case "RangeReference": return !operands().every(givesReference)
    case "UnaryExpression": return inner.firstChild!.name == "@" && lacks(config, "referenceOperators")
    case "TrimRangeOp": return lacks(config, "referenceOperators")
    case "File": case "DynamicDataExchange": return lacks(config, "externalReferences")
    case "StructuredReference":
      return !lacks(config, "tablePrefixes") ||
        inner.firstChild!.name != "TableName" && lacks(config, "tableShorthand")
    // The formula's own row, as in `[@Sales]`.
    case "SpecialItem": return read(node.from, node.to) == "@" && lacks(config, "tableShorthand")
    case "OptionalParameter": return lacks(config, "optionalParameters")
    case "FieldAccess": return lacks(config, "fieldAccess")
    case "ArrayFormula": return lacks(config, "arrayFormulas")
    case "ArrayConstant": return lacks(config, "arrayExpressions") && !operands().every(isConstant)
    // A `;` between arguments that another character separates.
    case "Separator":
      return read(node.from, node.to) == ";" && inner.parent?.name != "ArrayConstant" &&
        (config.argumentSeparator ?? defaultDialect.argumentSeparator) != ";" && lacks(config, "semicolonArguments")
    case "::": return lacks(config, "tablePrefixes")
    case "!": return inner.parent!.name == "QualifiedReference" && !lacks(config, "tablePrefixes")
  }
  return false
}

function unsupported(tree: Tree, text: string, dialect: Dialect, report: Report) {
  let read = (from: number, to: number) => text.slice(from, to)
  tree.iterate({
    enter: ({node}) => {
      if (node.type.isError) return false
      if (!dialectLacks(node, read, dialect)) return true
      report(node, "unsupported", "Not in this spreadsheet")
      return false
    }
  })
}

// Error nodes, and tokens their own reader wouldn't read. Returns the last token and whether the
// parser ran out of text.
function syntaxErrors(tree: Tree, text: string, config: FormulaConfig, dialect: Dialect,
                      report: Report): {last: SyntaxNode | null, cutShort: boolean} {
  let end = text.trimEnd().length, isMisread = misread(config, dialect), slice = (node: SyntaxNode) =>
    text.slice(node.from, node.to)
  let last: SyntaxNode | null = null, cutShort = false, gap = false
  eachToken(tree, node => {
    if (gap || isMisread(node, slice(node))) report(node, "syntax", 'Unexpected "$"', shortened(slice(node)))
    gap = false
    last = node
  }, node => {
    if (node.to > node.from) report(node, "syntax", 'Unexpected "$"', shortened(slice(node)))
    else if (node.from >= end) cutShort = true
    else gap = true
  })
  return {last, cutShort}
}

function unknownFunctions(tree: Tree, text: string, config: FormulaConfig, dialect: Dialect, report: Report) {
  let isUnlisted = unlisted(config, dialect)
  if (!isUnlisted) return
  let read = (from: number, to: number) => text.slice(from, to), translate = translator(dialect)
  eachToken(tree, node => {
    let word = read(node.from, node.to)
    if (isUnlisted(node, word) && !isInScope(node, read, translate))
      report(node, "unknownFunction", 'Unknown function "$"', shortened(word))
  })
}

function unfinished(tree: Tree, text: string, {last, cutShort}: {last: SyntaxNode | null, cutShort: boolean},
                    report: Report) {
  let {open, string} = openSyntax(tree, text), closing = closersOf(open)
  if (cutShort && last && endsCutShort(last))
    report(last, "unfinished", 'Missing a value after "$"', shortened(text.slice(last.from, last.to)))
  else if (cutShort && !closing)
    report({from: last ? last.from : 0, to: text.trimEnd().length}, "unfinished", "Unfinished formula")
  if (string && closing) report(string, "unfinished", 'Missing closing quote and "$"', closing)
  else if (string) report(string, "unfinished", "Missing closing quote")
  else if (closing) report(open[open.length - 1], "unfinished", 'Missing "$"', closing)
}

/// Lists, in order, the problems a spreadsheet would refuse a formula
/// for, as far as its syntax tells. `tree` is the parse of `text` by
/// [`parser`](#lezer-spreadsheet.parser), configured for `config`
/// with [`parserConfig`](#lezer-spreadsheet.parserConfig).
export function lintFormula(tree: Tree, text: string, config: FormulaConfig = {}): FormulaProblem[] {
  let problems: FormulaProblem[] = [], dialect = resolveDialect(config)
  let report: Report = ({from, to}, kind, phrase, argument = null) => problems.push({from, to, kind, phrase, argument})
  unsupported(tree, text, dialect, report)
  let end = syntaxErrors(tree, text, config, dialect, report)
  unknownFunctions(tree, text, config, dialect, report)
  unfinished(tree, text, end, report)
  return problems.sort((a, b) => a.from - b.from)
}

export function inDialect(state: EditorState, from: number, to: number): boolean {
  let dialect = getSpreadsheetDialect(state).config, lacks = false
  let read = (from: number, to: number) => state.sliceDoc(from, to)
  formulaTree(state).iterate({
    from, to,
    enter: node => {
      if (node.from >= from && node.to <= to && dialectLacks(node, read, dialect)) lacks = true
      return !lacks
    }
  })
  return !lacks
}
