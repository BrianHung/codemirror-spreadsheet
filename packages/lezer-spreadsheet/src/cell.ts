import {Ch} from "./characters"
import {CellPosition, defaultDialect, ReferenceNotation} from "./dialect"

/// A row or column, counted from zero, and whether it is written with
/// `$`.
export interface AxisPosition {
  /// The row or column.
  index: number
  /// Whether it is written with `$`.
  absolute: boolean
}

const letters = "([A-Za-z]+)", digits = "([0-9]+)"
const a1Cell = new RegExp(`^(\\$?)${letters}(\\$?)${digits}$`)
const a1Column = new RegExp(`^(\\$?)${letters}$`)
const a1Row = new RegExp(`^(\\$?)${digits}$`)
const r1c1Number = "(?:\\[(-?[0-9]+)\\]|([0-9]+))?"
const r1c1Cell = new RegExp(`^R${r1c1Number}C${r1c1Number}$`, "i")
const r1c1Row = new RegExp(`^R${r1c1Number}$`, "i")
const r1c1Column = new RegExp(`^C${r1c1Number}$`, "i")
const r1c1Shapes: Readonly<Record<string, RegExp>> = {Cell: r1c1Cell, Row: r1c1Row, Column: r1c1Column}

/// Whether the text of a `Cell`, `Row` or `Column` node reads as one
/// in R1C1, whatever cell its relative offsets count from.
/// @hide
export function r1c1Shaped(node: string, text: string): boolean {
  return !!r1c1Shapes[node]?.test(text)
}

function columnIndex(letters: string): number | null {
  if (!/^[a-z]+$/i.test(letters)) return null
  let n = 0
  for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) & 31)
  return n - 1
}

function checkIndex(index: number): number {
  if (!Number.isInteger(index) || index < 0) throw new RangeError(`Invalid index ${index}`)
  return index
}

/// The letters that name a column counted from zero. Throws a
/// `RangeError` for an index that isn't a whole number from zero.
export function columnLetters(column: number): string {
  let out = ""
  for (let n = checkIndex(column) + 1; n > 0; n = Math.floor((n - 1) / 26))
    out = String.fromCharCode(Ch.A + ((n - 1) % 26)) + out
  return out
}

function within(index: number | null, absolute: boolean, size: number): AxisPosition | null {
  return index != null && Number.isSafeInteger(index) && index >= 0 && index < size ? {index, absolute} : null
}

function r1c1Axis(match: RegExpExecArray, at: number, from: number, size: number): AxisPosition | null {
  let relative = match[at], absolute = match[at + 1]
  return absolute != null ? within(+absolute - 1, true, size)
    : within(from + (relative == null ? 0 : +relative), false, size)
}

function rows(notation: ReferenceNotation): number {
  return notation.maxRows ?? defaultDialect.maxRows
}

function columns(notation: ReferenceNotation): number {
  return notation.maxColumns ?? defaultDialect.maxColumns
}

function origin(notation: ReferenceNotation): CellPosition {
  return notation.origin ?? {row: 0, column: 0}
}

function r1c1Part(position: AxisPosition, from: number): string {
  return position.absolute ? String(position.index + 1) : position.index == from ? ""
    : `[${position.index - from}]`
}

/// Whether a whole row or column is written alone, as `R2` is in
/// R1C1 and `B` where references have table prefixes, rather than as
/// a range of itself.
/// @hide
export function writtenAlone(axis: "row" | "column", notation: ReferenceNotation): boolean {
  return notation.referenceStyle == "R1C1" || axis == "column" && !!notation.tablePrefixes
}

export function parseRow(text: string, notation: ReferenceNotation = {}): AxisPosition | null {
  if (notation.referenceStyle == "R1C1") {
    let m = r1c1Row.exec(text)
    return m && r1c1Axis(m, 1, origin(notation).row, rows(notation))
  }
  let m = a1Row.exec(text)
  return m && within(+m[2] - 1, !!m[1], rows(notation))
}

export function parseColumn(text: string, notation: ReferenceNotation = {}): AxisPosition | null {
  if (notation.referenceStyle == "R1C1") {
    let m = r1c1Column.exec(text)
    return m && r1c1Axis(m, 1, origin(notation).column, columns(notation))
  }
  let m = a1Column.exec(text)
  return m && within(columnIndex(m[2]), !!m[1], columns(notation))
}

/// One end of a reference, as written: a cell, or with a null row or
/// column, a whole column or row.
export interface ReferenceEnd {
  /// The row, or null for a whole column.
  row: AxisPosition | null
  /// The column, or null for a whole row.
  column: AxisPosition | null
}

export function parseCell(text: string, notation: ReferenceNotation = {}):
    {row: AxisPosition, column: AxisPosition} | null {
  let row: AxisPosition | null, column: AxisPosition | null
  if (notation.referenceStyle == "R1C1") {
    let m = r1c1Cell.exec(text)
    if (!m) return null
    row = r1c1Axis(m, 1, origin(notation).row, rows(notation))
    column = r1c1Axis(m, 3, origin(notation).column, columns(notation))
  } else {
    let m = a1Cell.exec(text)
    if (!m) return null
    row = within(+m[4] - 1, !!m[3], rows(notation))
    column = within(columnIndex(m[2]), !!m[1], columns(notation))
  }
  return row && column && {row, column}
}

function formatRow(row: AxisPosition, notation: ReferenceNotation): string {
  if (notation.referenceStyle == "R1C1") return `R${r1c1Part(row, origin(notation).row)}`
  return (row.absolute ? "$" : "") + (row.index + 1)
}

function formatColumn(column: AxisPosition, notation: ReferenceNotation): string {
  if (notation.referenceStyle == "R1C1") return `C${r1c1Part(column, origin(notation).column)}`
  return (column.absolute ? "$" : "") + columnLetters(column.index)
}

/// Reads a cell, such as `$B$2`, or a whole column or row, such as
/// `$B` or `2`, or returns null.
export function parseEnd(text: string, notation: ReferenceNotation = {}): ReferenceEnd | null {
  let cell = parseCell(text, notation)
  if (cell) return cell
  let column = parseColumn(text, notation)
  if (column) return {row: null, column}
  let row = parseRow(text, notation)
  return row && {row, column: null}
}

/// Writes a cell, or a whole column or row, as
/// [`parseEnd`](#lezer-spreadsheet.parseEnd) reads it. Throws a
/// `RangeError` for an index that isn't a whole number from zero.
export function formatEnd({row, column}: ReferenceEnd, notation: ReferenceNotation = {}): string {
  for (let axis of [row, column]) if (axis) checkIndex(axis.index)
  if (row && column)
    return notation.referenceStyle == "R1C1" ? formatRow(row, notation) + formatColumn(column, notation)
      : formatColumn(column, notation) + formatRow(row, notation)
  if (column) return formatColumn(column, notation)
  if (row) return formatRow(row, notation)
  throw new RangeError("Empty reference end")
}
