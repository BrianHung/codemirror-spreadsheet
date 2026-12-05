import type { EditorState } from "@codemirror/state";
import type { CellCorner, CellPosition } from "lezer-spreadsheet";
import type { CellRange } from "../parse-reference";
import type { FormulaMode } from "./modes";

/** Whether the pointer covers cells, whole columns or whole rows. */
export type PointerSpan = "cells" | "columns" | "rows";
export type PointerSource = "key" | "mouse";
/** Where the active cell goes when an entry ends or the host navigates, and why. */
export interface GridStep {
  /** Rows to move, negative for up. */
  rows: number;
  /** Columns to move, negative for left. */
  columns: number;
  /** Whether Shift was held, to extend the selection. */
  extend?: boolean | undefined;
  /** Whether Ctrl or Cmd was held, to jump toward the edge. */
  jump?: boolean | undefined;
  /** The key, when it was Enter, Tab or Home rather than an arrow. More keys may be added in minor versions. */
  key?: "enter" | "tab" | "home" | undefined;
  /** Whether the entry fills the selected cells, as Ctrl-Enter does in Excel. */
  fill?: boolean | undefined;
  /** Whether the entry is an array formula, as with Ctrl-Shift-Enter. */
  array?: boolean | undefined;
}

export interface TextSpan {
  from: number;
  to: number;
}

/** What `PointingConfig.move` is told about a move. */
export interface PointerMove {
  state: EditorState;
  /** Rows to move, negative for up. */
  rows: number;
  /** Columns to move, negative for left. */
  columns: number;
  /** The sheet the pointer is on, or null for the formula's. */
  sheet: string | null;
  /** Whether the move extends the range. */
  extend: boolean;
  /** Whether the move jumps toward the edge. */
  jump: boolean;
}

export interface PointedReference {
  anchor: CellCorner;
  head: CellCorner;
  span: PointerSpan;
  sheet: string | null;
  sheetTo: string | null;
  operator?: string | undefined;
}

export interface PlacedReference extends PointedReference, TextSpan {}

/** A reference made by pointing. */
export interface PointerDescription {
  /** The text written for it. */
  text: string;
  /** The cell the range started from. */
  anchor: CellPosition;
  /** The cell that moves when the range extends. */
  head: CellPosition;
  span: PointerSpan;
  /** Its sheet. Without a prefix this is the formula's sheet. */
  sheet: string | null;
  /** The last sheet of a range across sheets, or null. */
  sheetTo: string | null;
  /** The cells it covers. */
  range: CellRange;
}

/** The reference being pointed at, and where it is in the text. */
export interface Pointer extends PointerDescription {
  from: number;
  to: number;
}

export interface WriteTarget extends TextSpan {
  pointed: PlacedReference | null;
  lead?: string | undefined;
}

export interface PointingState {
  mode: FormulaMode;
  pointed: PlacedReference | null;
  // Whether this entry has pointed since it was last in edit mode, which stops Excel's arrows committing it.
  hasPointed: boolean;
}
