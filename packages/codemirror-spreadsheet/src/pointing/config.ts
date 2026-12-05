import { type EditorState, Facet } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { CellPosition } from "lezer-spreadsheet";
import { formulaSheet, readOption, spreadsheetConfig } from "../config";
import type { FormulaMode } from "./modes";
import type { GridStep, PointerDescription, PointerMove } from "./types";

export interface PointingConfig {
  /** How many rows the pointer can reach, on the given sheet. Defaults to the dialect's limit. */
  rows?: number | ((state: EditorState, sheet: string | null) => number) | undefined;
  /** How many columns the pointer can reach, on the given sheet. Defaults to the dialect's limit. */
  columns?: number | ((state: EditorState, sheet: string | null) => number) | undefined;
  /** Where an arrow key takes the pointer, such as over hidden rows or to the edge of the data. Defaults to one cell. */
  move?: ((from: CellPosition, move: PointerMove) => CellPosition) | undefined;
  /** The text written for a pointed reference, or null for the default. */
  formatReference?: ((reference: PointerDescription, state: EditorState) => string | null | undefined) | undefined;
  /** Whether a mark shows where a reference can start. Defaults to true. */
  cue?: boolean | undefined;
  /** The starting mode. Use `"ready"` for a formula bar that is always on screen. Defaults to `"enter"`. */
  mode?: Exclude<FormulaMode, "point"> | undefined;
  /** Called for Enter, Tab and the arrow keys that end the entry. Return true once it is stored. */
  commit?: ((view: EditorView, direction: GridStep) => boolean) | undefined;
  /** Called in ready mode for Enter, Tab and the arrow keys, to move the active cell. */
  navigate?: ((view: EditorView, direction: GridStep) => boolean) | undefined;
  /** Called for Escape. Return true once the entry is thrown away. */
  cancel?: ((view: EditorView) => boolean) | undefined;
}

export const pointingConfig = /* @__PURE__ */ Facet.define<PointingConfig, PointingConfig>({ combine: (values) => values[0] ?? {} });

export function gridSize(state: EditorState, sheet: string | null): { rows: number; columns: number } {
  const { rows, columns } = state.facet(pointingConfig);
  const { dialect } = state.facet(spreadsheetConfig);
  const named = sheet ?? formulaSheet(state);
  const count = (size: number | undefined, most: number) => (size !== undefined && size >= 1 ? Math.min(Math.floor(size), most) : most);
  return {
    rows: count(readOption(rows, state, named), dialect.maxRows),
    columns: count(readOption(columns, state, named), dialect.maxColumns),
  };
}
