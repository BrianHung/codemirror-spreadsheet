import type {Diagnostic, LintSource} from "@codemirror/lint"
import {formulaTree, getSpreadsheetDialect} from "./dialect"
import {lintFormula} from "./problems"

// The editor marks only what reads whole: the dialects close or refuse an unfinished formula, and
// a completion may leave a prefix to finish.
const editorKinds = new Set(["unsupported", "unknownFunction"])

/// Returns a lint source, for [`linter`](#lint.linter), that marks
/// what [`lintFormula`](#codemirror-spreadsheet.lintFormula) finds of
/// syntax the dialect lacks and calls of functions its spec doesn't
/// define, but not the syntax errors of a formula being typed. Its
/// messages go through [`phrase`](#state.EditorState.phrase), as
/// `Unknown function "$"`. Give the linter
/// [`needsFormulaRefresh`](#codemirror-spreadsheet.needsFormulaRefresh).
export function spreadsheetLinter(): LintSource {
  return ({state}) => {
    let {config, functions} = getSpreadsheetDialect(state)
    return lintFormula(formulaTree(state), state.doc.toString(), {...config, functions})
      .filter(({kind}) => editorKinds.has(kind))
      .map(({from, to, phrase, argument}): Diagnostic =>
        ({from, to, severity: "error", message: state.phrase(phrase, argument)}))
  }
}
