import type {SyntaxNode} from "@lezer/common"
import {inDeadReference} from "codemirror-spreadsheet"
import {englishName, translator} from "lezer-spreadsheet"
import {check, checker, CheckOptions, Problem} from "./check"

/// The contents of a formula, in source order, including repetitions.
export interface FormulaAnalysis {
  /// Names of called functions, folded to upper case and translated
  /// to English where the dialect supplies a translation.
  functions: readonly string[]
  /// Explicit cell, range, spill and table references as written.
  /// Names and computed references aren't resolved.
  references: readonly string[]
  /// Number, string, boolean and error literals as written, including
  /// string quotes and signs on numbers.
  constants: readonly string[]
  /// The greatest number of nested named calls. Zero for no calls.
  functionDepth: number
  /// The same problems as [`checkFormula`](#spreadsheet-formula-check.checkFormula).
  problems: readonly Problem[]
}

const callNodes = new Set(["FunctionCall", "RefFunctionCall"])
const literals = new Set(["Number", "String", "Boolean", "Error", "RefError"])

const explicitItems = new Set(["Cell", "Column", "Row", "ColumnRange", "RowRange", "StructuredReference"])

function explicit(node: SyntaxNode | null): boolean {
  let item = node?.name == "QualifiedReference" ? node.lastChild : node
  return !!item && explicitItems.has(item.name)
}

function explicitReference(node: SyntaxNode): boolean {
  if (node.name == "SpillReference" && node.firstChild) node = node.firstChild
  return node.name == "RangeReference" ? explicit(node.firstChild) && explicit(node.lastChild) : explicit(node)
}

/// Lists what a formula contains without evaluating it. For incomplete
/// input, reports the parts the parser recognized alongside the problems.
export function analyzeFormula(formula: string, options: CheckOptions = {}): FormulaAnalysis {
  let spec = checker(options), tree = spec.parser.parse(formula)
  let translate = translator(spec.config), mayBeDeleted = formula.includes("#")
  let functions: string[] = [], references: string[] = [], constants: string[] = []
  let depth = 0, functionDepth = 0
  tree.iterate({
    enter(node) {
      let {name, from, to} = node
      if (callNodes.has(name)) {
        let callee = node.node.firstChild!
        functions.push(englishName(formula.slice(callee.from, callee.to), translate))
        functionDepth = Math.max(functionDepth, ++depth)
      } else if (literals.has(name)) {
        constants.push(formula.slice(from, to))
      } else if (name == "UnaryExpression") {
        let unary = node.node
        if (unary.firstChild?.name == "ArithOp" && unary.lastChild?.name == "Number") {
          constants.push(formula.slice(from, to))
          return false
        }
      } else if (node.type.is("Reference") && explicitReference(node.node)) {
        if (!mayBeDeleted || !inDeadReference(node.node)) references.push(formula.slice(from, to))
        return false
      }
      return true
    },
    leave(node) {
      if (callNodes.has(node.name)) depth--
    }
  })
  return {functions, references, constants, functionDepth, problems: check(formula, spec, tree)}
}
