export const MAX_ROWS = 1048576;
export const MAX_COLUMNS = 16384;

export interface CellPosition {
  row: number;
  column: number;
}

export interface CellCorner extends CellPosition {
  rowAbsolute: boolean;
  columnAbsolute: boolean;
}

export interface AxisPosition {
  index: number;
  absolute: boolean;
}

/** How references are read and written. */
export interface ReferenceNotation {
  /** Defaults to `"A1"`. */
  style?: "A1" | "R1C1" | undefined;
  /** The cell relative R1C1 references count from. Defaults to A1. */
  origin?: CellPosition | undefined;
  /** The rows a sheet has. Defaults to Excel's. */
  rows?: number | undefined;
  /** The columns a sheet has. Defaults to Excel's. */
  columns?: number | undefined;
}

const a1Cell = /^(\$?)([A-Za-z]{1,3})(\$?)([0-9]{1,8})$/;
const a1Column = /^(\$?)([A-Za-z]{1,3})$/;
const a1Row = /^(\$?)([0-9]{1,8})$/;
const r1c1Number = "(?:\\[(-?[0-9]+)\\]|([0-9]+))?";
const r1c1Cell = new RegExp(`^R${r1c1Number}C${r1c1Number}$`, "i");
const r1c1Row = new RegExp(`^R${r1c1Number}$`, "i");
const r1c1Column = new RegExp(`^C${r1c1Number}$`, "i");

export function columnIndex(letters: string): number {
  if (!/^[a-z]+$/i.test(letters)) return -1;
  let n = 0;
  for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) & 31);
  return n - 1;
}

export function columnLetters(column: number): string {
  let out = "";
  for (let n = column + 1; n > 0 && n < Infinity; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
  return out;
}

const within = (index: number, absolute: boolean, size: number): AxisPosition | null =>
  index >= 0 && index < size ? { index, absolute } : null;

const r1c1Axis = (relative: string | undefined, absolute: string | undefined, origin: number, size: number) =>
  absolute !== undefined ? within(+absolute - 1, true, size) : within(origin + (relative === undefined ? 0 : +relative), false, size);

const r1c1Part = (position: AxisPosition, origin: number) =>
  position.absolute ? String(position.index + 1) : position.index === origin ? "" : `[${position.index - origin}]`;

export function parseRow(text: string, notation: ReferenceNotation = {}): AxisPosition | null {
  if (notation.style === "R1C1") {
    const m = r1c1Row.exec(text);
    return m && r1c1Axis(m[1], m[2], notation.origin?.row ?? 0, notation.rows ?? MAX_ROWS);
  }
  const m = a1Row.exec(text);
  return m && within(+m[2] - 1, !!m[1], notation.rows ?? MAX_ROWS);
}

export function parseColumn(text: string, notation: ReferenceNotation = {}): AxisPosition | null {
  if (notation.style === "R1C1") {
    const m = r1c1Column.exec(text);
    return m && r1c1Axis(m[1], m[2], notation.origin?.column ?? 0, notation.columns ?? MAX_COLUMNS);
  }
  const m = a1Column.exec(text);
  return m && within(columnIndex(m[2]), !!m[1], notation.columns ?? MAX_COLUMNS);
}

export function parseCell(text: string, notation: ReferenceNotation = {}): CellCorner | null {
  let row: AxisPosition | null;
  let column: AxisPosition | null;
  if (notation.style === "R1C1") {
    const m = r1c1Cell.exec(text);
    if (!m) return null;
    row = r1c1Axis(m[1], m[2], notation.origin?.row ?? 0, notation.rows ?? MAX_ROWS);
    column = r1c1Axis(m[3], m[4], notation.origin?.column ?? 0, notation.columns ?? MAX_COLUMNS);
  } else {
    const m = a1Cell.exec(text);
    if (!m) return null;
    row = within(+m[4] - 1, !!m[3], notation.rows ?? MAX_ROWS);
    column = within(columnIndex(m[2]), !!m[1], notation.columns ?? MAX_COLUMNS);
  }
  return row && column && { row: row.index, column: column.index, rowAbsolute: row.absolute, columnAbsolute: column.absolute };
}

export function formatRow(row: AxisPosition, notation: ReferenceNotation = {}): string {
  if (notation.style === "R1C1") return `R${r1c1Part(row, notation.origin?.row ?? 0)}`;
  return (row.absolute ? "$" : "") + (row.index + 1);
}

export function formatColumn(column: AxisPosition, notation: ReferenceNotation = {}): string {
  if (notation.style === "R1C1") return `C${r1c1Part(column, notation.origin?.column ?? 0)}`;
  return (column.absolute ? "$" : "") + columnLetters(column.index);
}

export function formatCell(cell: CellCorner, notation: ReferenceNotation = {}): string {
  const row = formatRow({ index: cell.row, absolute: cell.rowAbsolute }, notation);
  const column = formatColumn({ index: cell.column, absolute: cell.columnAbsolute }, notation);
  return notation.style === "R1C1" ? row + column : column + row;
}
