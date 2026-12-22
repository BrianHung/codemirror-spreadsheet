import {completionStatus, currentCompletions, hasNextSnippetField, hasPrevSnippetField, selectedCompletionIndex,
        setSelectedCompletion, moveCompletionSelection} from "@codemirror/autocomplete"
import {insertNewline, isolateHistory} from "@codemirror/commands"
import {Annotation, EditorSelection, EditorState, SelectionRange, StateCommand, Transaction,
        TransactionSpec} from "@codemirror/state"
import {Command, EditorView} from "@codemirror/view"
import {SyntaxNode} from "@lezer/common"
import {AxisPosition, CellPosition, foldName, formatEnd, ReferenceEnd} from "lezer-spreadsheet"
import {CommitStep, FormulaMode, GridStep, PointerMove, pointingConfig} from "./config"
import {behavior, contextConfig, formulaTree, getSpreadsheetDialect, readNotation} from "./dialect"
import {canStartOperand, followsOperandStart, isFormula, isOpenString, refusedOnEnter, spaceFrom, TextSpan, tokenNameAt,
        typedPrefixAt, typedSheetAt} from "./formula"
import {Address, addressAt, asWritten, describePointer, endOf, isSingleCell, PlacedReference, placedReferenceAt,
        placedReferenceBefore, PointedReference, pointedText, positionOf, referenceAt, samePosition} from "./pointer"
import {ascending, CellRange, cellsNode, findTable, formulaReferences, formulaTable, FormulaReference, gridSize,
        partsOf, readsBack, sameName, sameSheetIn, sheetNamed, Span} from "./references"
import {announceMode, arrowsOnlyPoint, cycledEffect, formulaMode, isAtCaret, movedSheet, openPickListEffect,
        pointerSheet, pointingState, setFormulaModeEffect, setHomeEffect, setPointedEffect, setPointerSheetEffect,
        startQuery} from "./state"
import {cellNodes, lineRanges, rangeStart, wordTokens} from "./syntax"

type PointerSource = "key" | "mouse"

interface WriteTarget extends TextSpan {
  pointed: PlacedReference | null
  lead?: string
  trail?: string
}

function replacing(pointed: PlacedReference): WriteTarget {
  return {pointed, from: pointed.from, to: pointed.to}
}

function spanTarget({from, to}: TextSpan): WriteTarget {
  return {pointed: null, from, to}
}

function selectedReference(state: EditorState, {from, to}: TextSpan): TextSpan | null {
  let whole = referenceAt(state, to)
  if (!whole || whole.to != to) return null
  let afterSheet = from > whole.from && state.sliceDoc(from - 1, from) == "!" &&
    formulaTree(state).resolveInner(from, 1).from == from
  return from == whole.from || afterSheet ? whole : null
}

// True for a selected parameter placeholder, which a pointed reference replaces.
function replacedByOperand(state: EditorState, {from, to}: TextSpan): boolean {
  return canStartOperand(state.update({changes: {from, to}, filter: false}).state, from)
}

export function writeTarget(state: EditorState, source: PointerSource): WriteTarget | null {
  let target = targetAt(state, source)
  if (!target || target.lead == null && !followsOperandStart(state, target.from)) return null
  let field = state.field(pointingState)
  return source == "key" && behavior(state).appends && !field.cycled ? afterPointer(state, target) : target
}

// A click replaces a selected reference, and a point a selected parameter placeholder.
function selectionTarget(state: EditorState, source: PointerSource): WriteTarget | null {
  let selection = state.selection.main, {clickReplacesSelection, writesParameters} = behavior(state)
  let replaced = source == "mouse" && clickReplacesSelection ? selectedReference(state, selection) : null
  let span = replaced ?? (writesParameters && replacedByOperand(state, selection) ? selection : null)
  return span && spanTarget(span)
}

function targetAt(state: EditorState, source: PointerSource): WriteTarget | null {
  let field = state.field(pointingState, false), caret = state.selection.main
  if (!field || state.readOnly) return null
  let {entry: {mode, typedInEdit}, pointed} = field, config = behavior(state)
  if (!caret.empty) return mode == "ready" ? null : selectionTarget(state, source)
  if (pointed && isAtCaret(pointed.reference, caret)) return replacing(pointed.reference)
  let caretTakesKeys = mode == "edit" && source == "key" && !config.pointsInEditMode &&
    !(config.keepEditMode && typedInEdit)
  if (mode == "ready" || caretTakesKeys) return null
  let span = typedSheetAt(state, caret.head) ?? (canStartOperand(state, caret.head) ? caret : null)
  if (span) return spanTarget(span)
  return config.appends ? joinedToOperand(state, caret.head, source) : null
}

function inListAt(state: EditorState, pos: number): boolean {
  for (let node: SyntaxNode | null = formulaTree(state).resolveInner(pos, -1); node; node = node.parent) {
    if (node.name == "ArgList") return true
    if (node.name == "ParenthesizedReference" || node.name == "UnionReference")
      return getSpreadsheetDialect(state).config.referenceOperators
    if (node.name == "ParenthesizedExpression" || node.name == "ArrayConstant") return false
  }
  return false
}

// A reference written after the pointer joins it with the argument separator, or, where each point
// writes a new reference, outside a list with `+`, or `&` after a string.
function joinerAt(state: EditorState, pos: number, operator = "+"): string {
  return inListAt(state, pos) || !behavior(state).appends ? getSpreadsheetDialect(state).config.argumentSeparator
    : operator
}

function afterPointer(state: EditorState, target: WriteTarget): WriteTarget {
  return target.pointed ? {pointed: null, from: target.to, to: target.to, lead: joinerAt(state, target.to)} : target
}

// The colon's operand may be qualified by a table or sheet, so look at the token, not the node.
function danglingColon(state: EditorState, token: SyntaxNode): boolean {
  return token.name == ":" && rangeStart.has(tokenNameAt(state, token.from, -1))
}

// A range across sheets is on each sheet it spans, whichever end the pointer reached it from.
function onRange(state: EditorState, pointed: PointedReference, sheet: string | null): boolean {
  return sameSheetIn(state, pointed.sheet, sheet) ||
    pointed.sheetTo != null && sameSheetIn(state, pointed.sheetTo, sheet)
}

// Where each point writes a new reference, one right after an operand joins it as one after the
// pointer does, and one before an operand joins it with a trailing operator. A click replaces a typed
// reference, word or prefix, ends a range after its colon, and closes an open string.
function joinedToOperand(state: EditorState, pos: number, source: PointerSource): WriteTarget | null {
  let end = spaceFrom(state, pos), token = formulaTree(state).resolveInner(end, -1), mouse = source == "mouse"
  let typed = referenceAt(state, pos) ?? typedPrefixAt(state, pos)?.node ?? (wordTokens.has(token.name) ? token : null)
  if (typed?.to == pos) return mouse ? spanTarget(typed) : null
  if (token.to != end) return null
  if (mouse && danglingColon(state, token)) return {pointed: null, from: pos, to: pos, lead: ""}
  if (followsOperandStart(state, pos)) {
    let trail = joinerAt(state, pos)
    let joined = state.update({changes: {from: pos, insert: trail}, filter: false}).state
    return canStartOperand(joined, pos) ? {pointed: null, from: pos, to: pos, trail} : null
  }
  let open = isOpenString(state, token)
  if (open && !mouse) return null
  // A bracket closes its operand, which starts where the bracket's node does.
  let operand = token.name == ")" || token.name == "}" ? token.parent!.from : token.from
  let lead = (open ? '"' : "") + joinerAt(state, operand, token.name == "String" ? "&" : "+")
  let joined = state.update({changes: {from: pos, insert: lead}, filter: false}).state
  return canStartOperand(joined, pos + lead.length) ? {pointed: null, from: pos, to: pos, lead} : null
}

// A drag extends the reference its press wrote.
function clickTarget(state: EditorState, {add, extend}: {add?: boolean, extend?: boolean}): WriteTarget | null {
  let target = writeTarget(state, "mouse")
  return target && (add || !extend && behavior(state).appends) ? afterPointer(state, target) : target
}

type Dispatch = (tr: Transaction) => void

function clampIndex(index: number, size: number) {
  return Math.max(0, Math.min(size - 1, Math.round(index) || 0))
}

function clampCell(state: EditorState, cell: CellPosition, sheet: string | null = null): CellPosition {
  let {rows, columns} = gridSize(state, sheet)
  return {row: clampIndex(cell.row, rows), column: clampIndex(cell.column, columns)}
}

function originCell(state: EditorState) {
  return clampCell(state, state.facet(contextConfig).origin)
}

// A pick, or a run of `$` cycles, is one undo step, however long it takes: revising it keeps the time
// of its first edit.
function revisionHistory(state: EditorState, cycling: boolean, revising = true) {
  let {editTime, cycled} = state.field(pointingState)
  return revising && cycled == cycling && editTime != null ? Transaction.time.of(editTime)
    : isolateHistory.of("before")
}

// A pointed reference shouldn't start completion.
function writeReference(state: EditorState, target: WriteTarget, written: PointedReference,
                        history: Annotation<unknown>): TransactionSpec {
  let {pointed} = target
  let reference = {...written, operator: written.operator ?? (pointed ? pointed.operator : null)}
  let text = pointedText(state, reference)
  let lead = target.lead ?? ""
  let from = target.from + lead.length, to = from + text.length
  return {
    changes: {from: target.from, to: target.to, insert: lead + text + (target.trail ?? "")},
    selection: EditorSelection.cursor(to),
    effects: [
      setPointedEffect.of({...reference, from, to}),
      EditorView.announce.of(isSingleCell(reference) ? text : state.phrase("$ selected", text)),
      ...announceMode(state, "enter")
    ],
    annotations: history,
    scrollIntoView: true
  }
}

function sameAddress(a: Address, b: Address) {
  return samePosition(a, b) && a.row.absolute == b.row.absolute && a.column.absolute == b.column.absolute
}

function movePointerTo(sheet: string): TransactionSpec {
  return {effects: [setPointerSheetEffect.of(sheet), EditorView.announce.of(sheet)]}
}

function samePointed(state: EditorState, a: PointedReference, b: PointedReference): boolean {
  return a.span == b.span && (a.sheet == null) == (b.sheet == null) && sameSheetIn(state, a.sheet, b.sheet) &&
    sameName(a.sheetTo, b.sheetTo) && sameName(a.table, b.table) && sameAddress(a.anchor, b.anchor) &&
    sameAddress(a.head, b.head)
}

function point(state: EditorState, dispatch: Dispatch, target: WriteTarget, written: PointedReference,
               sheet: string | null = null): boolean {
  let {pointed} = target
  let reference = asWritten(state, written)
  let move = sheet != null && sheet != state.field(pointingState).entry.sheet ? movePointerTo(sheet) : null
  if (pointed && samePointed(state, pointed, reference)) {
    if (move) dispatch(state.update(move))
    return true
  }
  let write = writeReference(state, target, reference, revisionHistory(state, false, !!pointed))
  let tr = move ? state.update(write, move) : state.update(write)
  if (!tr.docChanged) return false
  // Check the transaction the host actually allowed. A filter can rewrite or drop it.
  let placed = tr.state.field(pointingState, false)?.pointed?.reference
  if (!placed || !readsBack(tr.state, placed.from, placed.to, describePointer(state, reference, ""))) return false
  dispatch(tr)
  return true
}

function spanAfter(pointed: PointedReference | null, movesRow: boolean, movesColumn: boolean): Span {
  let span = pointed ? pointed.span : "cells"
  return span == "columns" && !movesRow ? "columns" : span == "rows" && !movesColumn ? "rows" : "cells"
}

function movedTo(state: EditorState, cell: CellPosition, from: Address | null) {
  return addressAt(cell, behavior(state).keepAbsolute ? from : null)
}

function kept(state: EditorState, address: Address) {
  return movedTo(state, positionOf(address), address)
}

function singleCell(cell: CellPosition, sheet: string | null): PointedReference {
  let address = addressAt(cell)
  return {anchor: address, head: address, sheet, sheetTo: null, table: null, span: "cells", operator: null}
}

// With `stays`, the next move writes the pointer where it is, as on a sheet not pointed at yet.
type PointerStart =
  {pointed: PointedReference, stays: true} | {pointed: PointedReference | null, stays: false}

function movedName(state: EditorState, sheet: string): string | null {
  return behavior(state).seamlessSheets && sameSheetIn(state, sheet, null) ? null : sheet
}

function sheetActiveCell(state: EditorState, sheet: string): CellPosition {
  let {activeCells} = state.facet(contextConfig)
  let name = Object.keys(activeCells).find(name => sameName(name, sheet))
  return clampCell(state, name ? activeCells[name] : {row: 0, column: 0}, sheet)
}

// On a sheet the pointer has moved to, or that a typed prefix names, pointing goes on from the last
// reference there, else starts at the formula's cell or the sheet's active cell.
function pointerStart(state: EditorState, target: WriteTarget): PointerStart {
  let sheet = movedSheet(state), {pointed} = target, field = state.field(pointingState)
  if (sheet == null) return {pointed: pointed ?? field.entry.home, stays: false}
  if (pointed?.sheetTo && onRange(state, pointed, sheet)) return {pointed, stays: false}
  let fromTypedPrefix = field.entry.sheet == null
  let written = fromTypedPrefix ? sheet : movedName(state, sheet)
  let visited = field.pointed?.visits.find(visit => sameSheetIn(state, visit.sheet, sheet))
  if (visited) return {pointed: {...visited, sheet: written}, stays: false}
  let {seamlessSheets, typedSheetStart} = behavior(state)
  let fromOrigin = sameSheetIn(state, sheet, null) || fromTypedPrefix && typedSheetStart == "origin"
  let cell = fromOrigin ? originCell(state) : sheetActiveCell(state, sheet)
  return {pointed: singleCell(cell, written), stays: !fromOrigin && !seamlessSheets}
}

/// Drops a colon or sheet prefix that nothing follows yet before the
/// caret, finishing the reference before it, as Numbers' Option-arrow
/// does.
export const dropDanglingPrefix: StateCommand = ({state, dispatch}) => {
  let caret = state.selection.main, pos = caret.head
  if (!isEditing(state) || state.readOnly || !caret.empty) return false
  let token = formulaTree(state).resolveInner(pos, -1)
  let from = typedPrefixAt(state, pos)?.node.from ?? (token.to == pos && danglingColon(state, token) ? token.from : -1)
  if (from < 0) return false
  let changes = state.changes({from, to: pos}), placed = placedReferenceBefore(state.update({changes, filter: false}).state, from)
  dispatch(state.update({changes, effects: placed ? setPointedEffect.of(placed) : [],
                        userEvent: "delete.backward"}))
  return true
}

/// Points at a cell reference typed at the end of the entry, as at a
/// finished one, as Numbers' Return first does.
export const finishReference: StateCommand = ({state, dispatch}) => {
  let caret = state.selection.main, field = state.field(pointingState, false)
  if (!field || !isEditing(state) || field.pointed || state.readOnly || caret.from != state.doc.length) return false
  let placed = placedReferenceBefore(state, caret.head)
  if (!placed || !isSingleCell(placed)) return false
  dispatch(state.update({effects: [setPointedEffect.of(placed), ...announceMode(state, "enter")]}))
  return true
}

/// Opens a pick list on the pointer, as Excel's Alt-ArrowDown does.
/// The editor shows none, but the list takes the arrow keys until the
/// text changes.
export const openPickList: StateCommand = ({state, dispatch}) => {
  let pointed = state.field(pointingState, false)?.pointed
  if (!pointed || state.readOnly) return false
  if (!pointed.pickList) dispatch(state.update({effects: openPickListEffect.of(null)}))
  return true
}

function adjacentSheet(state: EditorState, direction: 1 | -1): string | null {
  let {sheets} = state.facet(contextConfig)
  if (!sheets.length) return null
  let index = sheets.findIndex(name => sameName(name, pointerSheet(state)))
  return sheets[index < 0 ? (direction > 0 ? 0 : sheets.length - 1)
                : clampIndex(index + direction, sheets.length)]
}

function towardEdge(from: number, step: number) {
  return step < 0 ? 0 : step > 0 ? Infinity : from
}

// With `jump`, the end of a run of filled cells, else the next filled cell, else the sheet's edge,
// or, `pastData` or toward an edge the axis lacks, straight to the edge.
function defaultMove(state: EditorState, from: CellPosition, move: PointerMove, pastData: boolean): CellPosition {
  let {rows, columns, jump, sheet, table} = move
  let filled = pastData ? null : state.facet(pointingConfig).filled
  if (!jump) return {row: from.row + rows, column: from.column + columns}
  let size = gridSize(state, sheet), on = {sheet, table}
  if (!filled || rows > 0 && size.rows == Infinity || columns > 0 && size.columns == Infinity)
    return {row: towardEdge(from.row, rows), column: towardEdge(from.column, columns)}
  let dr = Math.sign(rows), dc = Math.sign(columns), cell = from, run = false
  for (;;) {
    let row = cell.row + dr, column = cell.column + dc
    if (row < 0 || row >= size.rows || column < 0 || column >= size.columns) break
    let next = {row, column}, occupied = filled(state, next, on)
    // Only two adjacent filled cells start a run.
    if (cell == from && occupied) run = filled(state, from, on)
    if (occupied != run) return run ? cell : next
    cell = next
  }
  return cell
}

interface PointOptions {
  /// Then move the pointer to the next or previous sheet, as Google
  /// Sheets' Alt-arrows do. Defaults to staying on the sheet.
  toSheet?: 1 | -1
  /// Jump past the data to the grid's edge, as Numbers'
  /// Option-Cmd-arrows do. Defaults to false.
  pastData?: boolean
}

/// Returns a command that points at the cell `step` away from the
/// pointer, or from the formula's cell, writing a reference where one
/// can go. Elsewhere it returns false, leaving the key to the next
/// binding, as it does for a jump toward an edge the grid doesn't
/// have.
export function movePointer(step: GridStep, options: PointOptions = {}): StateCommand {
  let {rows, columns, extend = false, jump = false} = step, {toSheet, pastData = false} = options
  return ({state, dispatch}) => {
    if (state.readOnly || listTakes(state, step)) return false
    if (state.field(pointingState, false)?.pointed?.pickList) return true
    let target = writeTarget(state, "key")
    if (!target) return false
    let next = toSheet ? adjacentSheet(state, toSheet) : null
    let sheetAfter = sameName(next, pointerSheet(state)) ? null : next
    let start = pointerStart(state, target)
    if (start.stays) return point(state, dispatch, target, start.pointed, sheetAfter)
    let {pointed} = start
    let sheet = pointed ? pointed.sheet : null, table = pointed ? pointed.table : null
    let origin = originCell(state)
    let corner = !pointed ? null : extend ? pointed.head : pointed.anchor
    let from = corner ? positionOf(corner) : origin
    let moved = {rows, columns, extend, jump, sheet: sheet ?? state.facet(contextConfig).sheet,
                 table: table ?? formulaTable(state)}
    let {move} = state.facet(pointingConfig)
    let to = clampCell(state, move ? move(state, from, moved) : defaultMove(state, from, moved, pastData), sheet)
    if (!Number.isFinite(to.row + to.column)) return false
    let head = movedTo(state, to, corner)
    let anchor = !extend ? head : pointed ? kept(state, pointed.anchor) : addressAt(origin)
    let span = spanAfter(pointed, rows != 0, columns != 0)
    return point(state, dispatch, target,
                 {anchor, head, sheet, sheetTo: pointed ? pointed.sheetTo : null, table, span,
                  operator: null}, sheetAfter)
  }
}

/// Returns a command that moves the pointer to the next or previous
/// sheet, or with `extend`, points through to it.
export function movePointerToSheet(direction: 1 | -1, options: {
  /// Whether to point through to the sheet, writing a range across
  /// sheets where the dialect has them. Defaults to false.
  extend?: boolean
} = {}): StateCommand {
  let {extend = false} = options
  return ({state, dispatch}) => {
    let target = writeTarget(state, "key"), nextSheet = adjacentSheet(state, direction)
    if (!target || nextSheet == null) return false
    if (sameName(nextSheet, pointerSheet(state))) return true
    let {anchor, head, sheet, span} = pointerOrOrigin(state, target)
    if (!extend || !getSpreadsheetDialect(state).config.sheetRanges ||
        (sheet ?? state.facet(contextConfig).sheet) == null) {
      dispatch(state.update(movePointerTo(nextSheet)))
      return true
    }
    let onSheet = (address: Address) => movedTo(state, clampCell(state, positionOf(address), sheet), address)
    return point(state, dispatch, target,
                 {anchor: onSheet(anchor), head: onSheet(head), sheet, sheetTo: nextSheet,
                  table: null, span, operator: null}, nextSheet)
  }
}

function pointerOrOrigin(state: EditorState, target: WriteTarget): PointedReference {
  return pointerStart(state, target).pointed ?? singleCell(originCell(state), null)
}

function pointWhole(span: "columns" | "rows"): StateCommand {
  return ({state, dispatch}) => {
    let target = writeTarget(state, "key")
    if (!target) return false
    let pointed = pointerOrOrigin(state, target)
    let anchor = kept(state, pointed.anchor), head = kept(state, pointed.head)
    return point(state, dispatch, target, {...pointed, anchor, head, span})
  }
}

/// Points at whole columns through the pointer, as Excel's Ctrl-Space
/// does.
export const pointWholeColumns: StateCommand = pointWhole("columns")

/// Points at whole rows through the pointer, as Excel's Shift-Space
/// does.
export const pointWholeRows: StateCommand = pointWhole("rows")

/// Returns a command that moves the pointer to the first column, or
/// with `jump` the first cell, as Excel's Home and Ctrl-Home do.
export function movePointerHome(step: Pick<GridStep, "extend" | "jump"> = {}): StateCommand {
  let {extend = false, jump = false} = step
  return ({state, dispatch}) => {
    let target = writeTarget(state, "key")
    if (!target) return false
    let pointed = pointerOrOrigin(state, target)
    let corner = extend ? pointed.head : pointed.anchor
    let head = movedTo(state, {row: jump ? 0 : corner.row.index, column: 0}, corner)
    let anchor = extend ? kept(state, pointed.anchor) : head
    return point(state, dispatch, target, {...pointed, anchor, head, span: spanAfter(pointed, jump, true)})
  }
}

interface ClickOptions {
  /// Whether to extend the range being pointed at, as a Shift-click
  /// does. Defaults to false.
  extend?: boolean
  /// Whether to add another reference after the pointer, as a
  /// Ctrl-click or Cmd-click does, joined by the argument separator
  /// or, in Numbers outside an argument list, `+`. Defaults to false.
  add?: boolean
  /// The sheet clicked on. Defaults to the formula's own.
  sheet?: string | null
  /// The last sheet of a range across sheets. Defaults to null.
  sheetTo?: string | null
  /// The table clicked in, as in Numbers. Defaults to the formula's
  /// own.
  table?: string | null
  /// `"columns"` or `"rows"` to point at whole columns or rows, as a
  /// click on a header does. Defaults to cells.
  kind?: "columns" | "rows"
}

// The table a click names, or null for the formula's own. Each Numbers sheet can have its own
// `Table 1`.
function clickedTable(state: EditorState, sheet: string | null, table: string | null): string | null {
  let own = !getSpreadsheetDialect(state).config.tablePrefixes ||
    sameSheetIn(state, sheet, null) && sameName(table, formulaTable(state))
  return own ? null : table
}

function pointAt(view: EditorView, cell: CellPosition, target: WriteTarget, options: ClickOptions): boolean {
  let {state} = view, {pointed} = target
  let shown = sheetNamed(state, options.sheet ?? null) ?? state.facet(contextConfig).sheet
  let moved = state.field(pointingState).entry.sheet
  // Excel writes a typed prefix naming the formula's own sheet into the clicked reference.
  let keepsPrefix = behavior(state).typedSheetStart == "origin" && !!typedSheetAt(state, state.selection.main.head)
  let clicked = moved == null && !keepsPrefix && sameSheetIn(state, shown, null) ? null : shown
  let table = clickedTable(state, shown, options.table ?? null)
  let extended = options.extend && pointed && onRange(state, pointed, clicked) &&
    sameName(pointed.table, table) ? pointed : null
  let sheet = extended ? extended.sheet : clicked != null ? movedName(state, clicked) : null
  let clamped = clampCell(state, cell, sheet)
  let head = movedTo(state, clamped, pointed && pointed.head)
  let anchor = extended ? kept(state, extended.anchor)
    : movedTo(state, clamped, pointed && pointed.anchor)
  let sheetTo = options.sheetTo != null ? sheetNamed(state, options.sheetTo)
    : extended ? extended.sheetTo : null
  let span: Span = options.kind ?? (extended ? extended.span : "cells")
  // Numbers qualifies the whole range once, even when the typed end named just the table.
  if (table && span == "cells" && target.from == target.to && tokenNameAt(state, target.from, -1) == ":") {
    let start = placedReferenceBefore(state, target.from - 1)
    if (start && isSingleCell(start) && sameName(start.table, table) &&
        sameSheetIn(state, start.sheet ?? findTable(state, table)?.sheet ?? null, shown)) {
      target = {...target, from: start.from}
      anchor = start.anchor
    }
  }
  return point(state, view.dispatch, target, {anchor, head, sheet, sheetTo, table, span, operator: null},
               clicked)
}

/// Handles a click on the grid by pointing at the cell where a
/// reference can go, or else committing the entry with the cell as
/// [`to`](#codemirror-spreadsheet.CommitStep.to).
export function clickCell(cell: CellPosition, options: ClickOptions = {}): Command {
  return view => {
    if (!isEditing(view.state)) return false
    let target = clickTarget(view.state, options)
    return target ? pointAt(view, cell, target, options) : commitFormulaWith({to: cell})(view)
  }
}

// A list on screen takes the plain vertical arrows, unless all it offers is the word typed; a
// pending one takes nothing.
function listTakes(state: EditorState, {key, rows, extend, jump}: CommitStep): boolean {
  if (key || rows == 0 || extend || jump) return false
  let caret = state.selection.main.head, word = formulaTree(state).resolveInner(caret, -1)
  let typed = foldName(state.sliceDoc(word.from, caret))
  return currentCompletions(state).some(option => foldName(option.label) != typed)
}

function arrowCommitsEntry(state: EditorState) {
  return !isFormula(state) || behavior(state).arrowCommits == "untilPointed" &&
    !state.field(pointingState).entry.hasPointed
}

function isEditing(state: EditorState) {
  let mode = formulaMode(state)
  return mode != null && mode != "ready"
}

function commitOrNavigate(view: EditorView, step: CommitStep): boolean {
  let {state} = view
  let {commit, navigate} = state.facet(pointingConfig)
  if (!isEditing(state))
    return !!navigate && !state.readOnly && navigate(view, step)
  if (!commit || listTakes(state, step)) return false
  return refusedOnEnter(state) || startQuery(view, signal => commit(view, step, signal))
}

/// Returns a command that calls
/// [`pointing`](#codemirror-spreadsheet.pointing)'s `commit` with
/// `step` while editing, or its `navigate` in ready mode, returning
/// false without that option. An entry the app won't end, such as
/// `=1+` in Google Sheets, takes the key without a call. A Tab step
/// returns false while a snippet has a field to move to that way.
export function commitFormulaWith(step: Partial<CommitStep>): Command {
  let full: CommitStep = {...step, rows: step.rows ?? 0, columns: step.columns ?? 0}
  let hasField = step.key != "Tab" ? null : full.columns < 0 ? hasPrevSnippetField : hasNextSnippetField
  return view => !hasField?.(view.state) && commitOrNavigate(view, full)
}

/// Commits the entry and stays in the cell, as
/// [`commitFormulaWith`](#codemirror-spreadsheet.commitFormulaWith)
/// does with an empty step, under the same conditions.
export const commitFormula: Command = commitFormulaWith({})

/// Returns a command for an arrow key or Home that
/// [`movePointer`](#codemirror-spreadsheet.movePointer) left: it
/// commits the entry where the editing app does, as
/// [`commitFormulaWith`](#codemirror-spreadsheet.commitFormulaWith)
/// would, and else keeps the key in the entry.
export function commitFormulaOnArrow(step: CommitStep): Command {
  return view => {
    let {state} = view
    let mode = formulaMode(state)
    if (mode == "ready") return commitOrNavigate(view, step)
    if (mode != "enter" || listTakes(state, step) || !state.selection.main.empty) return false
    return !step.jump && arrowCommitsEntry(state) ? commitOrNavigate(view, step) : arrowsOnlyPoint(state)
  }
}

/// Calls [`pointing`](#codemirror-spreadsheet.pointing)'s `cancel`
/// while editing. Returns false without that option, while a
/// completion list is open, or, unless the dialect writes a
/// function's parameters, while a snippet has a field to move to.
export const cancelFormula: Command = view => {
  let {state} = view
  let {cancel} = state.facet(pointingConfig)
  // Only an open list takes the key first, since completion's Escape would close a pending one too.
  if (completionStatus(state) == "active" || !behavior(state).writesParameters && hasNextSnippetField(state))
    return false
  return isEditing(state) && !!cancel && startQuery(view, signal => cancel(view, signal))
}

/// Moves the caret after the formula's `=` while editing, as
/// Numbers' Shift-Tab from a function's first parameter does.
export const cursorFormulaStart: StateCommand = ({state, dispatch}) => {
  let first = formulaTree(state).topNode.firstChild
  if (!isEditing(state) || first?.name != "=") return false
  dispatch(state.update({selection: {anchor: first.to}, scrollIntoView: true, userEvent: "select"}))
  return true
}

/// Takes the key while pointing, doing nothing, as Excel's End does.
export const ignoreWhilePointing: StateCommand = ({state}) => formulaMode(state) == "point"

/// Takes the key while editing, doing nothing, as Numbers' Home does.
export const ignoreWhileEditing: StateCommand = ({state}) => isEditing(state)

/// Moves the caret to the formula's start from a function's first
/// parameter, as Numbers' Shift-Tab does, and else takes the key
/// while editing. Returns false while a snippet has a previous field.
export const leaveFirstParameter: StateCommand = target => {
  if (hasPrevSnippetField(target.state)) return false
  // An active snippet always has a next field, so this is its first.
  return hasNextSnippetField(target.state) ? cursorFormulaStart(target) : ignoreWhileEditing(target)
}

function selectCompletion(index: (length: number) => number): Command {
  return view => {
    if (selectedCompletionIndex(view.state) == null) return false
    view.dispatch({effects: setSelectedCompletion(index(currentCompletions(view.state).length))})
    return true
  }
}

/// Selects the first completion in an open list, as Numbers'
/// ArrowUp does.
export const selectFirstCompletion: Command = selectCompletion(() => 0)

/// Selects the last completion in an open list, as Numbers'
/// ArrowDown does.
export const selectLastCompletion: Command = selectCompletion(length => length - 1)

export const previousCompletion = moveCompletionSelection(false)

/// Selects the previous completion in an open list, staying at the
/// first, as Google Sheets' Shift-Tab does.
export const selectPreviousCompletion: Command = view =>
  selectedCompletionIndex(view.state) == 0 || previousCompletion(view)

/// Inserts a line break while editing, as
/// [`insertNewline`](#commands.insertNewline) does.
export const insertNewlineInEntry: StateCommand = target =>
  isEditing(target.state) && !target.state.readOnly && insertNewline(target)

function toggleMode(repoint: boolean): StateCommand {
  return ({state, dispatch}) => {
    let mode = formulaMode(state)
    if (mode == null || state.readOnly) return false
    let toggled: FormulaMode = mode == "edit" ? "enter" : "edit"
    let caret = state.selection.main
    let repoints = repoint && caret.empty && (mode == "enter" || toggled == "enter")
    let pointed = repoints ? placedReferenceAt(state, caret.head) : null
    let spec: TransactionSpec = pointed ? {
      selection: EditorSelection.cursor(pointed.to),
      effects: [setFormulaModeEffect.of("enter"), setPointedEffect.of(pointed), setHomeEffect.of(pointed),
                ...announceMode(state, "enter")],
      userEvent: "select",
      scrollIntoView: true
    } : {effects: [setFormulaModeEffect.of(toggled), ...announceMode(state, toggled)]}
    dispatch(state.update(spec))
    return true
  }
}

/// Switches the entry between enter and edit mode, as Excel's F2
/// does.
export const toggleFormulaMode: StateCommand = toggleMode(false)

/// Switches the entry between enter and edit mode, pointing at the
/// reference under the caret, which new references then start from,
/// as Google Sheets' F2 does.
export const toggleFormulaModeAndPoint: StateCommand = toggleMode(true)

function isIndex(index: number, size: number) {
  return Number.isInteger(index) && index >= 0 && index < size
}

// An end without this axis, as a whole column has no row, cannot take one.
function movedAxis(ends: readonly ReferenceEnd[], axis: "row" | "column", from: number, to: number,
                   size: number): [AxisPosition | null, AxisPosition | null] | null {
  let [a, b] = ends.map(end => end[axis])
  let [low, high] = ends.length == 1 ? [a, a] : a && b ? ascending(a, b) : [a ?? b, null]
  if (low && !isIndex(from, size) || high && !isIndex(to, size)) return null
  return [low ? {...low, index: from} : null, high ? {...high, index: to} : null]
}

/// A change that moves the reference to cover the given cells,
/// keeping its prefix and `$` signs, as dragging its outline does, or
/// null when it can't, as outside an entry. For whole columns or rows,
/// end `range` at `Infinity`.
export function moveReference(state: EditorState, reference: FormulaReference,
                              range: CellRange): TransactionSpec | null {
  if (!reference.range || reference.kind == "name" || state.readOnly || !isEditing(state) ||
      state.sliceDoc(reference.from, reference.to) != reference.text) return null
  let notation = readNotation(state)
  let node = cellsNode(state, reference)
  let parts = node && partsOf(state, node)
  if (!node || !parts) return null
  let {ends, cellsFrom} = parts
  let [startRow, endRow] = ascending(range.startRow, range.endRow)
  let [startColumn, endColumn] = ascending(range.startColumn, range.endColumn)
  let grid = gridSize(state, reference.file ? null : reference.sheet)
  let rows = movedAxis(ends, "row", startRow, endRow, grid.rows)
  let columns = movedAxis(ends, "column", startColumn, endColumn, grid.columns)
  if (!rows || !columns) return null
  let first = formatEnd({row: rows[0], column: columns[0]}, notation)
  let last = formatEnd({row: rows[1], column: columns[1]}, notation)
  let oneEnd = first == last && (ends.length == 1 || reference.kind != "columns" && reference.kind != "rows")
  let insert = oneEnd ? first : first + (parts.operator || ":") + last
  let changes = state.changes({from: cellsFrom, to: node.to, insert})
  let next = state.update({changes, filter: false}).state, to = changes.mapPos(reference.to)
  // Text around the reference can read differently once it is rewritten, and a whole column covers
  // every row.
  if (formulaReferences(next).length != formulaReferences(state).length ||
      !readsBack(next, reference.from, to, {...reference, range: {startRow, startColumn, endRow, endColumn}}))
    return null
  let caret = state.selection.main
  let mode = formulaMode(state)
  let pointed = caret.empty && caret.head == reference.to && (mode == "enter" || mode == "point")
    ? placedReferenceBefore(next, to) : null
  return pointed ? {changes, selection: EditorSelection.cursor(to), effects: setPointedEffect.of(pointed)} : {changes}
}

interface CycledPart extends TextSpan {
  insert: string
  reference: FormulaReference
}

function flipped(position: AxisPosition | null): AxisPosition | null {
  return position ? {...position, absolute: !position.absolute} : null
}

function cycledEnd({row, column}: ReferenceEnd): ReferenceEnd {
  if (!row || !column) return {row: flipped(row), column: flipped(column)}
  return {row: {...row, absolute: column.absolute == row.absolute},
          column: {...column, absolute: !column.absolute}}
}

// Only a reference as it is colored cycles.
function cycledParts(state: EditorState, {from, to}: TextSpan): CycledPart[] {
  let notation = readNotation(state), references = formulaReferences(state)
  let parts: CycledPart[] = []
  formulaTree(state).iterate({
    from, to,
    enter: node => {
      if (!cellNodes.has(node.name)) return !node.type.isError
      let reference = references.find(r => r.from <= node.from && node.to <= r.to)
      let cells = reference && cellsNode(state, reference)
      let read = cells && partsOf(state, cells)
      let end = read?.ends[node.from == read.cellsFrom ? 0 : 1]
      if (reference && end)
        parts.push({from: node.from, to: node.to, insert: formatEnd(cycledEnd(end), notation), reference})
      return false
    }
  })
  return parts
}

// A part next to text the parser could not read can run into it once rewritten, so only parts that
// read back as written change.
function partsReadingBack(state: EditorState, parts: readonly CycledPart[]): CycledPart[] {
  let changes = state.changes(parts)
  let next = state.update({changes, filter: false}).state
  return parts.filter(({reference}) =>
    readsBack(next, changes.mapPos(reference.from, -1), changes.mapPos(reference.to, 1), reference))
}

// Where a colon is an operator, a typed range of cells is two references and F4 cycles the one at
// the caret; otherwise, and in a range of whole columns or rows, it cycles the whole reference.
function typedSpanAt(state: EditorState, pos: number): TextSpan | null {
  let reference = referenceAt(state, pos)
  if (!reference || !getSpreadsheetDialect(state).config.referenceOperators) return reference
  let {from, to} = reference
  for (let node: SyntaxNode | null = formulaTree(state).resolveInner(pos, from < pos ? -1 : 1);
       node && from <= node.from && node.to <= to; node = node.parent)
    if (lineRanges.has(node.name) || cellNodes.has(node.name) &&
        !(node.parent && lineRanges.has(node.parent.name))) return node
  return reference
}

function cyclePointed(state: EditorState, pointed: PlacedReference): TransactionSpec {
  let cycled = (address: Address): Address => {
    let {row, column} = cycledEnd(endOf(address, pointed.span))
    return {row: row ?? address.row, column: column ?? address.column}
  }
  return writeReference(state, replacing(pointed), {...pointed, anchor: cycled(pointed.anchor), head: cycled(pointed.head)},
                        revisionHistory(state, true))
}

function cycleTyped(state: EditorState, selection: SelectionRange, selectInEdit: boolean): TransactionSpec | null {
  let span: TextSpan | null = selection.empty ? typedSpanAt(state, selection.head) : selection
  let parts = span ? partsReadingBack(state, cycledParts(state, span)) : []
  if (!span || !parts.length) return null
  let changes = state.changes(parts)
  let to = changes.mapPos(span.to, 1)
  let selects = !selection.empty || selectInEdit && formulaMode(state) == "edit"
  return {
    changes,
    annotations: revisionHistory(state, true),
    selection: selects ? EditorSelection.range(changes.mapPos(span.from, -1), to)
      : EditorSelection.cursor(changes.mapPos(selection.head, 1)),
    effects: EditorView.announce.of(changes.apply(state.doc).sliceString(changes.mapPos(span.from, -1), to)),
    scrollIntoView: true
  }
}

function cycle(selectInEdit: boolean): StateCommand {
  return ({state, dispatch}) => {
    let field = state.field(pointingState, false)
    if (!field || field.entry.mode == "ready" || state.readOnly) return false
    let selection = state.selection.main, placed = field.pointed?.reference
    let pointed = placed && isAtCaret(placed, selection) ? placed : null
    let spec = pointed ? cyclePointed(state, pointed) : cycleTyped(state, selection, selectInEdit)
    if (!spec) return false
    dispatch(state.update(spec, {effects: cycledEffect.of(null)}))
    return true
  }
}

/// Cycles the `$` signs of the reference at the caret, or of the
/// pointer, as `A1`, `$A$1`, `A$1`, `$A1`.
export const cycleAbsolute: StateCommand = cycle(false)

/// Cycles the `$` signs as
/// [`cycleAbsolute`](#codemirror-spreadsheet.cycleAbsolute) does,
/// selecting the reference in edit mode, as Excel's F4 does.
export const cycleAbsoluteAndSelect: StateCommand = cycle(true)
