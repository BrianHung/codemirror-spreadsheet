import type { CellPosition, CellRange } from "codemirror-spreadsheet";

export type Cell = CellPosition & { sheet: string };
/** A reference's outline. `from` is where the reference starts in the formula. */
export type Outline = { from: number; sheet: string; range: CellRange; color: string; dashed: boolean };

export interface Grid {
  activeCell: Cell;
  /** Each sheet's active cell, by name. */
  activeCells: Record<string, CellPosition>;
  /** The sheet on screen. */
  shownSheet: string;
  /** The element over the active cell that holds the in-cell editor. */
  cellEditor: HTMLElement;
  select(cell: CellPosition): void;
  moveActiveCell(step: { rows: number; columns: number }): void;
  /** The cell `by` away from `from`, past hidden rows and columns. */
  cellAfter(from: CellPosition, by: { rows: number; columns: number }): CellPosition;
  showSheet(name: string): void;
  showOutlines(outlines: Outline[]): void;
  focus(): void;
  onKeyDown: ((event: KeyboardEvent) => void) | null;
  onCellDoubleClick: ((event: MouseEvent, cell: CellPosition) => void) | null;
  onCellMouseDown: ((event: MouseEvent, cell: CellPosition) => void) | null;
  onCellMouseEnter: ((event: MouseEvent, cell: CellPosition) => void) | null;
  onColumnHeaderMouseDown: ((event: MouseEvent, column: number) => void) | null;
  onSheetTabMouseDown: ((event: MouseEvent, sheet: string) => void) | null;
  onOutlineDrag: ((outline: Outline, range: CellRange) => void) | null;
}

export interface Workbook {
  sheetNames: string[];
  rowCount(sheet: string): number;
  columnCount(sheet: string): number;
  /** What the cell holds, as the formula bar shows it. */
  cellText(cell: Cell): string;
  setCell(cell: Cell, text: string): void;
  /** The structured reference for a range inside a table, such as `Orders[Sales]`, or null. */
  tableColumnAt(range: CellRange): string | null;
}

export declare const grid: Grid;
export declare const workbook: Workbook;
export declare function fetchNames(prefix: string, signal: AbortSignal): Promise<string[]>;
export declare function fetchParameters(name: string): Promise<string[] | null>;
