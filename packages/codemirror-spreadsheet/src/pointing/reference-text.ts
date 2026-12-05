import type { EditorState } from "@codemirror/state";
import { type CellCorner, type CellPosition, formatCell, type ReferenceNotation } from "lezer-spreadsheet";
import { formulaSheet, readNotation, readOption, sameSheet, sheetNamed, spreadsheetConfig } from "../config";
import { ascending, type CellRange, endOfCorner, formatEnd } from "../parse-reference";
import { quoteSheetName } from "../sheet-name";
import { pointingConfig } from "./config";
import type { PointedReference, PointerDescription } from "./types";

export const toPosition = ({ row, column }: CellPosition): CellPosition => ({ row, column });

export const toCorner = (cell: CellPosition, absoluteLike?: CellCorner): CellCorner => ({
  ...toPosition(cell),
  rowAbsolute: absoluteLike?.rowAbsolute ?? false,
  columnAbsolute: absoluteLike?.columnAbsolute ?? false,
});

export const samePosition = (a: CellPosition, b: CellPosition) => a.row === b.row && a.column === b.column;

export const isSingleCell = ({ span, anchor, head }: PointedReference) => span === "cells" && samePosition(anchor, head);

export function sheetPrefix(state: EditorState, { sheet, sheetTo }: PointedReference): string {
  const near = sheet ?? formulaSheet(state);
  if (!sheetTo || sameSheet(near, sheetTo)) return sheet ? `${quoteSheetName(sheet)}!` : "";
  if (near === null) return `${quoteSheetName(sheetTo)}!`;
  const sheets = readOption(state.facet(spreadsheetConfig).sheets, state);
  const indexOf = (name: string) => sheets.findIndex((other) => sameSheet(other, name));
  const [first, last] = indexOf(near) > indexOf(sheetTo) ? [sheetTo, near] : [near, sheetTo];
  const needsQuotes = quoteSheetName(first) !== first || quoteSheetName(last) !== last;
  return needsQuotes ? `'${`${first}:${last}`.replace(/'/g, "''")}'!` : `${first}:${last}!`;
}

function writtenCorners({ anchor, head }: PointedReference): [topLeft: CellCorner, bottomRight: CellCorner] {
  const [top, bottom] = anchor.row <= head.row ? [anchor, head] : [head, anchor];
  const [left, right] = anchor.column <= head.column ? [anchor, head] : [head, anchor];
  const join = (rowOf: CellCorner, columnOf: CellCorner): CellCorner => ({
    row: rowOf.row,
    rowAbsolute: rowOf.rowAbsolute,
    column: columnOf.column,
    columnAbsolute: columnOf.columnAbsolute,
  });
  return [join(top, left), join(bottom, right)];
}

export function referenceText(reference: PointedReference, notation: ReferenceNotation, prefix: string): string {
  if (isSingleCell(reference)) return prefix + formatCell(reference.head, notation);
  return (
    prefix +
    writtenCorners(reference)
      .map((corner) => formatEnd(endOfCorner(corner, reference.span), notation))
      .join(reference.operator ?? ":")
  );
}

function coveredRange({ anchor, head, span }: PointedReference): CellRange {
  const [startRow, endRow] = span === "columns" ? [0, Infinity] : ascending(anchor.row, head.row);
  const [startColumn, endColumn] = span === "rows" ? [0, Infinity] : ascending(anchor.column, head.column);
  return { startRow, startColumn, endRow, endColumn };
}

export function describePointer(state: EditorState, reference: PointedReference, text: string): PointerDescription {
  const { span, sheet, sheetTo } = reference;
  return {
    text,
    anchor: toPosition(reference.anchor),
    head: toPosition(reference.head),
    range: coveredRange(reference),
    span,
    sheet: sheet === null ? formulaSheet(state) : sheetNamed(state, sheet),
    sheetTo: sheetNamed(state, sheetTo),
  };
}

/** The text pointing writes for a reference: the host's `formatReference`, or else the default. */
export function pointedText(state: EditorState, reference: PointedReference): string {
  const defaultText = referenceText(reference, readNotation(state), sheetPrefix(state, reference));
  return state.facet(pointingConfig).formatReference?.(describePointer(state, reference, defaultText), state) || defaultText;
}
