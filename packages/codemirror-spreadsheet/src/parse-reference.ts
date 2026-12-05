import {
  type AxisPosition,
  type CellCorner,
  formatCell,
  formatColumn,
  formatRow,
  parseCell,
  parseColumn,
  parseRow,
  type ReferenceNotation,
} from "lezer-spreadsheet";
import { parseSheetPrefix } from "./sheet-name";

/** The cells a reference covers, counted from zero, ends included. A whole column or row ends at `Infinity`. */
export interface CellRange {
  startRow: number;
  startColumn: number;
  endRow: number;
  endColumn: number;
}

/** A reference read from text. */
export interface ParsedReference {
  /** A single cell, a range of cells, or whole columns or rows. */
  kind: "cell" | "range" | "columns" | "rows";
  /** The sheet its prefix names, or null for none. */
  sheet: string | null;
  /** The last sheet of a range across sheets, such as `Sheet3` in `Sheet1:Sheet3!A1`, or null. */
  sheetTo: string | null;
  /** The workbook its prefix names, or null for none. */
  file: string | null;
  range: CellRange;
}

export interface ReferenceEnd {
  row?: AxisPosition;
  column?: AxisPosition;
}

export const ascending = (a: number, b: number): [number, number] => (a <= b ? [a, b] : [b, a]);

export const rangeOperator = /\.?:\.?/;

export const splitRange = (text: string): string[] => text.split(rangeOperator);

export function parseEnd(text: string, notation: ReferenceNotation): ReferenceEnd | null {
  const cell = parseCell(text, notation);
  if (cell) return { row: { index: cell.row, absolute: cell.rowAbsolute }, column: { index: cell.column, absolute: cell.columnAbsolute } };
  const column = parseColumn(text, notation);
  if (column) return { column };
  const row = parseRow(text, notation);
  return row && { row };
}

export function formatEnd({ row, column }: ReferenceEnd, notation: ReferenceNotation): string {
  if (row && column)
    return formatCell({ row: row.index, rowAbsolute: row.absolute, column: column.index, columnAbsolute: column.absolute }, notation);
  return column ? formatColumn(column, notation) : formatRow(row!, notation);
}

export const endOfCorner = (corner: CellCorner, span: "cells" | "columns" | "rows"): ReferenceEnd => ({
  row: span === "columns" ? undefined : { index: corner.row, absolute: corner.rowAbsolute },
  column: span === "rows" ? undefined : { index: corner.column, absolute: corner.columnAbsolute },
});

const isCell = (end: ReferenceEnd) => !!end.row && !!end.column;

function extent(a: AxisPosition | undefined, b: AxisPosition | undefined): [number, number] {
  if (a && b) return ascending(a.index, b.index);
  return [(a ?? b)?.index ?? 0, Infinity];
}

/** Reads one reference, such as `Sheet1!$A$1:B2`, with or without a leading `=`. Returns null for any other text. */
export function parseReference(text: string, notation: ReferenceNotation = {}): ParsedReference | null {
  const { sheet, file, rest } = parseSheetPrefix(text.trim().replace(/^=/, ""));
  const parts = splitRange(rest);
  if (parts.length > 2) return null;
  const isRange = parts.length === 2;
  const start = parseEnd(parts[0], notation);
  const end = isRange ? parseEnd(parseSheetPrefix(parts[1]).rest, notation) : start;
  if (!start || !end) return null;
  const cells = isCell(start) || isCell(end);
  if (!cells && (!start.row !== !end.row || (!isRange && notation.style !== "R1C1"))) return null;
  const [startRow, endRow] = extent(start.row, end.row);
  const [startColumn, endColumn] = extent(start.column, end.column);
  const kind = cells ? (isRange ? "range" : "cell") : start.row ? "rows" : "columns";
  const [first = null, last = null] = sheet?.split(":") ?? [];
  return { kind, sheet: first, sheetTo: last, file, range: { startRow, startColumn, endRow, endColumn } };
}
