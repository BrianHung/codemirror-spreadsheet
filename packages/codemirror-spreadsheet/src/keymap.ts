import {acceptCompletion, moveCompletionSelection} from "@codemirror/autocomplete"
import {historyKeymap} from "@codemirror/commands"
import {KeyBinding} from "@codemirror/view"
import {closeSignatureHelp} from "codemirror-parameter-hints"
import {cancelFormula, commitFormulaOnArrow, commitFormulaWith, cycleAbsolute, cycleAbsoluteAndSelect,
        dropDanglingPrefix, finishReference, ignoreWhileEditing, ignoreWhilePointing, insertNewlineInEntry,
        leaveFirstParameter, movePointer, movePointerHome, movePointerToSheet, openPickList, pointWholeColumns,
        pointWholeRows, previousCompletion, selectFirstCompletion, selectLastCompletion, selectPreviousCompletion,
        toggleFormulaMode, toggleFormulaModeAndPoint} from "./commands"
import {GridStep} from "./config"
import {toggleSignatureHelp} from "./hints"

const extend = {extend: true}
const up: GridStep = {rows: -1, columns: 0}
const down: GridStep = {rows: 1, columns: 0}
const left: GridStep = {rows: 0, columns: -1}
const right: GridStep = {rows: 0, columns: 1}
const stay: GridStep = {rows: 0, columns: 0}

const pointFirstCell = movePointerHome({jump: true})
const extendToFirstCell = movePointerHome({extend: true, jump: true})
const commitFill = commitFormulaWith({...stay, fill: true})
const commitArray = commitFormulaWith({...stay, array: true})

const nextCompletion = moveCompletionSelection(true)

type Key = Pick<KeyBinding, "key" | "mac">

function pointKey(key: Key, step: GridStep, pastData = false): KeyBinding {
  return {...key, run: movePointer(step, {pastData}), shift: movePointer({...step, extend: true}, {pastData})}
}

function arrow(key: Key, step: GridStep): KeyBinding[] {
  return [pointKey(key, step), {...key, run: commitFormulaOnArrow(step), shift: commitFormulaOnArrow({...step, extend: true})}]
}

function toEdge(step: GridStep): GridStep {
  return {...step, jump: true}
}

// Each key the editor acts on stops there, so a grid around the editor does not act on it too.
function entryKeys(bindings: readonly KeyBinding[]): readonly KeyBinding[] {
  return bindings.map(binding => ({...binding, stopPropagation: true}))
}

const toggleHints: KeyBinding = {key: "Shift-F1", run: toggleSignatureHelp}

const commitEnter: KeyBinding =
  {key: "Enter", run: commitFormulaWith({...down, key: "Enter"}), shift: commitFormulaWith({...up, key: "Enter"})}
const commitTab = commitFormulaWith({...right, key: "Tab"})

const entryEnds: readonly KeyBinding[] = [
  {key: "Enter", run: acceptCompletion},
  commitEnter,
  {key: "Tab", run: acceptCompletion},
  {key: "Tab", run: commitTab, shift: commitFormulaWith({...left, key: "Tab"})},
  {key: "Escape", run: cancelFormula}
]

const formulaKeys: readonly KeyBinding[] = [
  ...arrow({key: "ArrowUp"}, up),
  ...arrow({key: "ArrowDown"}, down),
  ...arrow({key: "ArrowLeft"}, left),
  ...arrow({key: "ArrowRight"}, right),
  ...arrow({key: "Mod-ArrowUp"}, toEdge(up)),
  ...arrow({key: "Mod-ArrowDown"}, toEdge(down)),
  ...arrow({key: "Mod-ArrowLeft"}, toEdge(left)),
  ...arrow({key: "Mod-ArrowRight"}, toEdge(right)),
  ...entryEnds,
  {key: "Alt-Enter", run: insertNewlineInEntry},
  {key: "End", run: ignoreWhilePointing, shift: ignoreWhilePointing}
]

/// Excel's keys for pointing, committing and cancelling, which
/// [`pointing`](#codemirror-spreadsheet.pointing) binds for a dialect
/// whose `editing` is `"excel"`.
///
/// - Arrow keys: point, or where no reference can go, commit the
///   entry until it has pointed; with Shift, extend the range
/// - Ctrl-Arrow (Cmd-Arrow or Ctrl-Arrow on macOS): point at the edge
///   of the data
/// - Home: point at the first column, or commit like an arrow;
///   Ctrl-Home (Cmd-Home or Ctrl-Home on macOS): point at the first
///   cell
/// - Ctrl-PageDown and Ctrl-PageUp, Ctrl-Alt-PageDown and
///   Ctrl-Alt-PageUp (Alt-ArrowRight and Alt-ArrowLeft on macOS):
///   move the pointer to the next or previous sheet; with Shift,
///   point through sheets
/// - Ctrl-Space: point at whole columns; Shift-Space: whole rows
/// - F4 (and Cmd-t on macOS): cycle the `$` signs of the reference at
///   the caret, selecting it in edit mode
/// - F2: switch between enter and edit mode
/// - Enter, Shift-Enter, Tab and Shift-Tab:
///   [`commitFormulaWith`](#codemirror-spreadsheet.commitFormulaWith),
///   moving down, up, right and left; Enter and Tab first accept a
///   selected completion, and Tab then moves between snippet fields
/// - Ctrl-Enter (Cmd-Enter or Ctrl-Enter on macOS): commit to fill
///   the selection; with Shift, commit an array formula
/// - Alt-Enter: insert a line break
/// - Escape: close the completion list, clear snippet fields, or
///   close the parameter hints before
///   [`cancelFormula`](#codemirror-spreadsheet.cancelFormula)
/// - End: nothing while pointing
/// - Alt-ArrowDown: open a pick list, which is not shown; the arrow
///   keys do nothing until typing closes it
/// - Shift-F1: hide or show the parameter hints
export const excelKeymap: readonly KeyBinding[] = entryKeys([
  {key: "Escape", run: closeSignatureHelp},
  ...formulaKeys,
  {key: "F4", run: cycleAbsoluteAndSelect},
  {key: "F2", run: toggleFormulaMode},
  ...arrow({mac: "Ctrl-ArrowUp"}, toEdge(up)),
  ...arrow({mac: "Ctrl-ArrowDown"}, toEdge(down)),
  ...arrow({mac: "Ctrl-ArrowLeft"}, toEdge(left)),
  ...arrow({mac: "Ctrl-ArrowRight"}, toEdge(right)),
  {key: "Home", run: movePointerHome(), shift: movePointerHome(extend)},
  {key: "Home", run: commitFormulaOnArrow({...stay, key: "Home"})},
  {key: "Ctrl-Home", mac: "Cmd-Home", run: pointFirstCell, shift: extendToFirstCell},
  {mac: "Ctrl-Home", run: pointFirstCell, shift: extendToFirstCell},
  {key: "Ctrl-PageDown", run: movePointerToSheet(1), shift: movePointerToSheet(1, extend)},
  {key: "Ctrl-PageUp", run: movePointerToSheet(-1), shift: movePointerToSheet(-1, extend)},
  {key: "Ctrl-Alt-PageDown", run: movePointerToSheet(1), shift: movePointerToSheet(1, extend)},
  {key: "Ctrl-Alt-PageUp", run: movePointerToSheet(-1), shift: movePointerToSheet(-1, extend)},
  {mac: "Alt-ArrowRight", run: movePointerToSheet(1), shift: movePointerToSheet(1, extend)},
  {mac: "Alt-ArrowLeft", run: movePointerToSheet(-1), shift: movePointerToSheet(-1, extend)},
  {key: "Alt-ArrowDown", run: openPickList},
  {key: "Ctrl-Space", run: pointWholeColumns},
  {key: "Shift-Space", run: pointWholeRows},
  {mac: "Cmd-t", run: cycleAbsoluteAndSelect},
  {key: "Ctrl-Enter", mac: "Cmd-Enter", run: commitFill, shift: commitArray},
  {mac: "Ctrl-Enter", run: commitFill, shift: commitArray},
  toggleHints
])

/// Google Sheets' keys for pointing, committing and cancelling.
///
/// - Arrow keys: point, or where no reference can go, commit an entry
///   that is not a formula; with Shift, extend the range
/// - Ctrl-Arrow (Cmd-Arrow on macOS): point at the edge of the data
/// - Alt-ArrowDown and Alt-ArrowUp: move the pointer down or up, then
///   to the next or previous sheet; with Shift, only to the sheet
/// - F4: cycle the `$` signs of the reference at the caret
/// - F2 and Ctrl-e: switch between enter mode, pointing at the
///   reference under the caret, and edit mode
/// - Enter, Shift-Enter, Tab and Shift-Tab:
///   [`commitFormulaWith`](#codemirror-spreadsheet.commitFormulaWith),
///   moving down, up, right and left; Enter, Shift-Enter and Tab
///   first accept a selected completion; Shift-Tab selects the
///   previous completion, staying at the first; after an operator,
///   as in `=1+`, they do nothing
/// - Ctrl-Shift-Enter (Cmd-Shift-Enter or Ctrl-Shift-Enter on macOS):
///   commit an array formula
/// - Ctrl-Enter (Cmd-Enter or Ctrl-Enter on macOS) and Alt-Enter:
///   insert a line break
/// - Escape: close the completion list, or else
///   [`cancelFormula`](#codemirror-spreadsheet.cancelFormula),
///   leaving the parameter hints to close after
/// - Home, End, Ctrl-Home and Ctrl-Space: nothing while pointing
/// - Shift-F1: hide or show the parameter hints
export const googleSheetsKeymap: readonly KeyBinding[] = entryKeys([
  {key: "Shift-Enter", run: acceptCompletion},
  {key: "Shift-Tab", run: selectPreviousCompletion},
  ...formulaKeys,
  {key: "F4", run: cycleAbsolute},
  {key: "F2", run: toggleFormulaModeAndPoint},
  {key: "Alt-ArrowDown", run: movePointer(down, {toSheet: 1}), shift: movePointerToSheet(1, extend)},
  {key: "Alt-ArrowUp", run: movePointer(up, {toSheet: -1}), shift: movePointerToSheet(-1, extend)},
  {key: "Ctrl-e", run: toggleFormulaModeAndPoint},
  {key: "Ctrl-Enter", mac: "Cmd-Enter", run: insertNewlineInEntry, shift: commitArray},
  {mac: "Ctrl-Enter", run: insertNewlineInEntry, shift: commitArray},
  {key: "Home", run: ignoreWhilePointing, shift: ignoreWhilePointing},
  {key: "Ctrl-Home", mac: "Cmd-Home", run: ignoreWhilePointing, shift: ignoreWhilePointing},
  {mac: "Ctrl-Home", run: ignoreWhilePointing, shift: ignoreWhilePointing},
  {key: "Ctrl-Space", run: ignoreWhilePointing, shift: ignoreWhilePointing},
  toggleHints
])

/// Numbers' keys for pointing, committing and cancelling.
///
/// - Alt-Arrow: add a reference to the cell beside the formula's,
///   leaving the plain arrow keys to move the caret, or drop a colon
///   or sheet prefix that nothing follows; with Shift, add a range
///   from the formula's cell
/// - Alt-Ctrl-Arrow (Alt-Cmd-Arrow on macOS): point at the edge of
///   the data
/// - Ctrl-k (Cmd-k on macOS): cycle the `$` signs of the reference at
///   the caret; the next point moves that reference
/// - Enter, Shift-Enter and Tab:
///   [`commitFormulaWith`](#codemirror-spreadsheet.commitFormulaWith),
///   moving down, up and right; Enter first accepts the selected
///   completion, or finishes a cell reference typed at the end; after
///   a prefix, as in `=Sheet1!`, they do nothing
/// - With the completion list open, Tab and ArrowRight: select the
///   next completion; ArrowLeft: the previous; ArrowDown: the last;
///   ArrowUp: the first
/// - Tab and Shift-Tab: move between the parameters an accepted
///   function writes; Tab from the last goes past the call, Shift-Tab
///   from the first to the formula's start
/// - Escape: close the completion list, or else
///   [`cancelFormula`](#codemirror-spreadsheet.cancelFormula),
///   leaving the parameter hints to close after
/// - Shift-Tab, Home and End: nothing
/// - Shift-F1: hide or show the parameter hints
export const numbersKeymap: readonly KeyBinding[] = entryKeys([
  ...["Alt-ArrowUp", "Alt-ArrowDown", "Alt-ArrowLeft", "Alt-ArrowRight"].map(key => ({key, run: dropDanglingPrefix})),
  pointKey({key: "Alt-ArrowUp"}, up),
  pointKey({key: "Alt-ArrowDown"}, down),
  pointKey({key: "Alt-ArrowLeft"}, left),
  pointKey({key: "Alt-ArrowRight"}, right),
  pointKey({key: "Alt-Mod-ArrowUp"}, toEdge(up), true),
  pointKey({key: "Alt-Mod-ArrowDown"}, toEdge(down), true),
  pointKey({key: "Alt-Mod-ArrowLeft"}, toEdge(left), true),
  pointKey({key: "Alt-Mod-ArrowRight"}, toEdge(right), true),
  {key: "Mod-k", run: cycleAbsolute},
  {key: "Enter", run: acceptCompletion},
  {key: "Enter", run: finishReference},
  commitEnter,
  {key: "Tab", run: nextCompletion},
  {key: "Tab", run: commitTab, shift: leaveFirstParameter},
  {key: "ArrowRight", run: nextCompletion},
  {key: "ArrowLeft", run: previousCompletion},
  {key: "ArrowDown", run: selectLastCompletion},
  {key: "ArrowUp", run: selectFirstCompletion},
  {key: "Home", run: ignoreWhileEditing},
  {key: "End", run: ignoreWhileEditing},
  {key: "Escape", run: cancelFormula},
  toggleHints
])

/// Keeps undo and redo in the entry once its history runs out, so
/// they don't reach a grid around the editor. `pointing` binds it at
/// the lowest precedence.
///
/// - The keys of [`historyKeymap`](#commands.historyKeymap): nothing
///   while editing
export const entryHistoryKeymap: readonly KeyBinding[] = historyKeymap.map(binding =>
  ({...binding, run: ignoreWhileEditing, preventDefault: false, stopPropagation: true}))
