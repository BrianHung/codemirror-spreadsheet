import {EditorState} from "@codemirror/state"
import {logException} from "@codemirror/view"
import {AxisPosition, CellPosition, foldName, formatEnd, ReferenceEnd} from "lezer-spreadsheet"
import {pointingConfig, PointerTarget} from "./config"
import {contextConfig, getSpreadsheetDialect, readNotation} from "./dialect"
import {isFormula, sides, TextSpan} from "./formula"
import {inDialect} from "./problems"
import {ascending, CellRange, cellsNode, FormulaReference, formulaReferences, formulaTable, parseInDialect, partsOf,
        quoteSheetName, sameName, sheetNamed, sheetTable, Span, tablePrefix} from "./references"

// For a host callback run during an update, where a throw would break it. A command lets a throw
// through, since a key handler logs it.
function callHost<T>(state: EditorState, fallback: () => T, call: () => T): T {
  try {
    return call()
  } catch (e) {
    logException(state, e)
    return fallback()
  }
}

// A cell as the pointer keeps it, with both axes even while it points at whole columns or rows,
// which an arrow key can turn back into cells.
export interface Address {
  row: AxisPosition
  column: AxisPosition
}

export interface PointedReference {
  anchor: Address
  head: Address
  span: Span
  sheet: string | null
  sheetTo: string | null
  table: string | null
  // The range operator its text was read with, or null to write the default.
  operator: string | null
}

export interface PlacedReference extends PointedReference, TextSpan {}

export function positionOf({row, column}: Address): CellPosition {
  return {row: row.index, column: column.index}
}

// The cell, with the `$` signs of `signsLike`.
export function addressAt(cell: CellPosition, signsLike: Address | null = null): Address {
  return {row: {index: cell.row, absolute: !!signsLike?.row.absolute},
          column: {index: cell.column, absolute: !!signsLike?.column.absolute}}
}

export function samePosition(a: Address, b: Address) {
  return a.row.index == b.row.index && a.column.index == b.column.index
}

// The end that writes the address, without the axis a whole column or row leaves out.
export function endOf({row, column}: Address, span: Span): ReferenceEnd {
  return {row: span == "columns" ? null : row, column: span == "rows" ? null : column}
}

export function isSingleCell({span, anchor, head}: PointedReference) {
  return span == "cells" && samePosition(anchor, head)
}

// A pointer carries only what its text shows: a range of sheets only where the dialect writes one,
// another sheet only before a table where references have table prefixes, and on a whole column or
// row only its axis's flag.
export function asWritten(state: EditorState, reference: PointedReference): PointedReference {
  let {sheet, sheetTo, table, span} = reference
  let own = state.facet(contextConfig).sheet, near = sheet ?? own
  if (near == null) [sheet, sheetTo] = [sheetTo, null]
  if (sheet != null && !table && getSpreadsheetDialect(state).config.tablePrefixes)
    [sheet, table] = sameName(sheet, own) ? [null, null] : [sheet, sheetTable(state, sheet)]
  let keepsSheetTo = !sheetTo || !table && getSpreadsheetDialect(state).config.sheetRanges &&
    !sameName(near, sheetTo)
  let axisSigns = ({row, column}: Address): Address => span == "cells" ? {row, column}
    : {row: {...row, absolute: span == "rows" && row.absolute},
       column: {...column, absolute: span == "columns" && column.absolute}}
  return {...reference, sheet, sheetTo: keepsSheetTo ? sheetTo : null, table,
          anchor: axisSigns(reference.anchor), head: axisSigns(reference.head)}
}

function sheetsInOrder(state: EditorState, {sheet, sheetTo}: PointedReference):
    Pick<PointedReference, "sheet" | "sheetTo"> {
  let context = state.facet(contextConfig)
  let near = sheet ?? context.sheet
  if (!sheetTo || near == null) return {sheet, sheetTo}
  let indexOf = (name: string) => context.sheets.findIndex(other => sameName(other, name))
  let from = indexOf(near), to = indexOf(sheetTo)
  return to >= 0 && from > to ? {sheet: sheetTo, sheetTo: near} : {sheet: near, sheetTo}
}

function sheetPrefix(state: EditorState, reference: PointedReference): string {
  let {table} = reference
  if (table) return tablePrefix(reference.sheet, table)
  let {sheet: first, sheetTo: last} = sheetsInOrder(state, reference)
  if (!first || !last) return first ? `${quoteSheetName(state, first)}!` : ""
  let needsQuotes = quoteSheetName(state, first) != first || quoteSheetName(state, last) != last
  return needsQuotes ? `'${`${first}:${last}`.replace(/'/g, "''")}'!` : `${first}:${last}!`
}

function writtenCorners({anchor, head}: PointedReference): [topLeft: Address, bottomRight: Address] {
  let [top, bottom] = ascending(anchor.row, head.row), [left, right] = ascending(anchor.column, head.column)
  return [{row: top, column: left}, {row: bottom, column: right}]
}

// A whole column or row is written alone where the dialect reads it alone, as `R2` in R1C1 and `B` in
// Numbers.
function referenceText(state: EditorState, reference: PointedReference, prefix: string): string {
  let notation = readNotation(state)
  if (isSingleCell(reference)) return prefix + formatEnd(reference.head, notation)
  let ends = writtenCorners(reference).map(corner => formatEnd(endOf(corner, reference.span), notation))
  let alone = !reference.operator && ends[0] == ends[1] && parseInDialect(state, ends[0]) != null
  return prefix + (alone ? ends[0] : ends.join(reference.operator || ":"))
}

function coveredRange(reference: PointedReference): CellRange {
  let [topLeft, bottomRight] = writtenCorners(reference), columns = reference.span == "columns",
    rows = reference.span == "rows"
  return {startRow: columns ? 0 : topLeft.row.index, startColumn: rows ? 0 : topLeft.column.index,
          endRow: columns ? Infinity : bottomRight.row.index, endColumn: rows ? Infinity : bottomRight.column.index}
}

export function describePointer(state: EditorState, reference: PointedReference,
                                text: string): PointerTarget {
  let {span} = reference
  let {sheet, sheetTo} = sheetsInOrder(state, reference)
  return {
    kind: span != "cells" ? span : isSingleCell(reference) ? "cell" : "range",
    sheet: sheet == null ? state.facet(contextConfig).sheet : sheetNamed(state, sheet),
    sheetTo: sheetNamed(state, sheetTo),
    file: null,
    table: reference.table || (sheet == null ? formulaTable(state) : null),
    range: coveredRange(reference),
    text,
    anchor: endOf(reference.anchor, span),
    head: endOf(reference.head, span)
  }
}

function defaultText(state: EditorState, reference: PointedReference): string {
  return referenceText(state, reference, sheetPrefix(state, reference))
}

export function pointedText(state: EditorState, reference: PointedReference): string {
  let fallback = defaultText(state, reference)
  let {formatReference} = state.facet(pointingConfig)
  if (!formatReference) return fallback
  let text = callHost(state, () => null,
                      () => formatReference(state, describePointer(state, reference, fallback)))
  return text ?? fallback
}

export function referenceAt(state: EditorState, pos: number): FormulaReference | null {
  let written = formulaReferences(state).filter(({kind}) => kind != "name" && kind != "structured")
  for (let side of sides) {
    let found = written.find(({from, to}) => side < 0 ? from < pos && pos <= to : from <= pos && pos < to)
    if (found) return found
  }
  return null
}

// A reference read from the text is pointed at only if it writes back. A spill is not: pointing
// writes cells.
export function placedReferenceAt(state: EditorState, pos: number): PlacedReference | null {
  let reference = isFormula(state) ? referenceAt(state, pos) : null
  let node = reference && reference.kind != "spill" ? cellsNode(state, reference) : null
  if (!node) return null
  let parts = partsOf(state, node)
  if (!parts) return null
  let [anchor, head = anchor] = parts.ends
  let span = spanOf(anchor)
  let placed: PlacedReference = {anchor: filled(anchor), head: filled(head), span, sheet: parts.sheet,
                                 sheetTo: parts.sheetTo, table: parts.table, operator: parts.operator,
                                 from: node.from, to: node.to}
  return writesBack(state, placed) ? placed : null
}

export function placedReferenceBefore(state: EditorState, pos: number): PlacedReference | null {
  let placed = placedReferenceAt(state, pos)
  return placed?.to == pos ? placed : null
}

export function writesBack(state: EditorState, placed: PlacedReference): boolean {
  let read = foldName(state.sliceDoc(placed.from, placed.to)), written = asWritten(state, placed)
  let writes = (text: string) => foldName(text) == read
  return inDialect(state, placed.from, placed.to) && (writes(pointedText(state, written)) ||
    writes(defaultText(state, written)))
}

function spanOf({row, column}: ReferenceEnd): Span {
  return row && column ? "cells" : row ? "rows" : "columns"
}

const firstLine: AxisPosition = {index: 0, absolute: false}

// A whole column or row keeps its first cell, where an arrow key turns it back into cells.
function filled({row, column}: ReferenceEnd): Address {
  return {row: row ?? firstLine, column: column ?? firstLine}
}
