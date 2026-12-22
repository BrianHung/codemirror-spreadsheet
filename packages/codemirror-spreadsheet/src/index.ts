import {LanguageSupport, MatchResult} from "@codemirror/language"
import {EditorState, Extension, Range} from "@codemirror/state"
import {Decoration, EditorView} from "@codemirror/view"
import {formulaCompletionSource, sheetPrefixInput} from "./complete"
import {contextConfig, Excel, FormulaContext, formulaTree, SpreadsheetDialect, spreadsheetDialect,
        spreadsheetLanguage} from "./dialect"
import {isFormula} from "./formula"
import {formulaSignature} from "./hints"
import {pointingState} from "./state"

export {SpreadsheetDialect, type SpreadsheetDialectSpec, type FunctionSpec, type ParameterSpec, Excel, GoogleSheets,
        Numbers, spreadsheetLanguage, type NameSpec, type TableSpec, type FormulaContext} from "./dialect"
export {pointing, pointCue} from "./view"
export {clickCell, movePointer, movePointerToSheet, movePointerHome, pointWholeColumns, pointWholeRows,
        dropDanglingPrefix, finishReference, openPickList, commitFormula, commitFormulaWith, commitFormulaOnArrow,
        cancelFormula, toggleFormulaMode, toggleFormulaModeAndPoint, insertNewlineInEntry, cursorFormulaStart,
        leaveFirstParameter, ignoreWhilePointing, ignoreWhileEditing, selectFirstCompletion, selectLastCompletion,
        selectPreviousCompletion, cycleAbsolute, cycleAbsoluteAndSelect, moveReference} from "./commands"
export {type CommitStep, type Pointer, type PointerTarget, type PointerMove, type FormulaMode, type SettableMode,
        type GridStep} from "./config"
export {excelKeymap, googleSheetsKeymap, numbersKeymap, entryHistoryKeymap} from "./keymap"
export {formulaMode, setFormulaModeEffect, currentPointer, pointerSheet} from "./state"
export {needsFormulaRefresh, toggleSignatureHelp, closedFormula} from "./hints"
export {spreadsheetLinter} from "./lint"
export {lintFormula, type FormulaProblem, dialectLacks} from "./problems"
export {inDeadReference} from "./syntax"
export {translateFormula, translateName} from "./translate"
export {parseReference, type ParsedReference, type CellRange, referenceHighlighting, formulaReferences,
        type FormulaReference, referenceColor} from "./references"
export {mirrorFormula, sharedHistory} from "./mirror"
export {ifOperand} from "./complete"
export {type CellPosition, type ReferenceEnd, type AxisPosition} from "lezer-spreadsheet"

/// @internal
export const __test = {contextConfig, formulaTree, formulaSignature, pointingState}

const support = [
  EditorView.editorAttributes.compute(["doc", spreadsheetDialect],
                                      state => ({"data-formula": String(isFormula(state))})),
  // Autocomplete keeps an open result as long as its source stays the same.
  spreadsheetLanguage.data.compute([spreadsheetDialect, contextConfig], () => ({autocomplete: formulaCompletionSource()})),
  spreadsheetLanguage.data.of({signatureHelp: formulaSignature, signatureTriggers: ["(", ",", ";"]}),
  sheetPrefixInput
]

interface SpreadsheetConfig {
  /// The formulas' dialect, with its functions, keys and editing
  /// behavior. Defaults to `Excel`, with no functions.
  dialect?: SpreadsheetDialect
}

/// The formula language in the config's dialect, with completion of
/// its functions and of the
/// [`formulaContext`](#codemirror-spreadsheet.formulaContext)'s
/// names, and a source for
/// [`signatureHelp`](#codemirror-parameter-hints.signatureHelp),
/// which refreshes with
/// [`needsFormulaRefresh`](#codemirror-spreadsheet.needsFormulaRefresh).
/// Given more than once, the first dialect applies.
/// Sets `data-formula` on the editor to `"true"` or `"false"`, as
/// the content is formula input or plain cell content.
export function spreadsheet(config: SpreadsheetConfig = {}): LanguageSupport {
  let dialect = config.dialect ?? Excel
  return new LanguageSupport(dialect.language, [dialect.extension, support])
}

/// Tells the editor where the formula is and what in the workbook it
/// can name. Given more than once, the lists and active cells join,
/// and the other fields must agree.
export function formulaContext(context: FormulaContext): Extension {
  return contextConfig.of(context)
}

const matchedBracket = Decoration.mark({class: "cm-matchingBracket"})
const unmatchedBracket = Decoration.mark({class: "cm-nonmatchingBracket"})

/// A [`renderMatch`](#language.bracketMatching^config.renderMatch)
/// for [`bracketMatching`](#language.bracketMatching) that leaves an
/// unclosed opening bracket unmarked, since the formula is still
/// being typed.
export function renderBracketMatch(match: MatchResult, state: EditorState): readonly Range<Decoration>[] {
  let decorations: Range<Decoration>[] = []
  if (!match.end && "([{".includes(state.sliceDoc(match.start.from, match.start.to))) return decorations
  let mark = match.matched ? matchedBracket : unmatchedBracket
  decorations.push(mark.range(match.start.from, match.start.to))
  if (match.end) decorations.push(mark.range(match.end.from, match.end.to))
  return decorations
}
