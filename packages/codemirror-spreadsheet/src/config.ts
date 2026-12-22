import {combineConfig, EditorState, Facet} from "@codemirror/state"
import {EditorView} from "@codemirror/view"
import {CellPosition, ReferenceEnd} from "lezer-spreadsheet"
import type {CellRange, FormulaReference, ParsedReference} from "./references"

/// An entry's mode: `"ready"` before typing, `"enter"` where the
/// arrow keys point, `"point"` while they do, and `"edit"` where they
/// move the caret. Modes may be added in a minor version.
export type FormulaMode = "ready" | "enter" | "point" | "edit"

/// A mode that
/// [`setFormulaModeEffect`](#codemirror-spreadsheet.setFormulaModeEffect)
/// can set, or a new state start in. `"point"` is left out, as only
/// pointing enters it.
export type SettableMode = "ready" | "enter" | "edit"

/// How the active cell moves when an entry ends, or when your app
/// navigates in ready mode.
export interface CommitStep {
  /// Rows to move, negative for up.
  rows: number
  /// Columns to move, negative for left.
  columns: number
  /// Whether to extend the selection, as Shift does.
  extend?: boolean
  /// Whether to jump toward the edge, as Ctrl or Cmd does.
  jump?: boolean
  /// The key that gave the step, when it was Enter, Tab or Home
  /// rather than an arrow. Keys may be added in a minor version.
  key?: "Enter" | "Tab" | "Home"
  /// Whether the entry fills the selected cells, as Ctrl-Enter does
  /// in Excel.
  fill?: boolean
  /// Whether the entry is an array formula, as with Ctrl-Shift-Enter.
  array?: boolean
  /// The cell clicked, when a click on the grid commits the entry.
  to?: CellPosition
}

/// A move of the pointer by keyboard, as
/// [`movePointer`](#codemirror-spreadsheet.movePointer) takes it.
export type GridStep = Pick<CommitStep, "rows" | "columns" | "extend" | "jump">

/// What the pointer points at, as
/// [`pointing`](#codemirror-spreadsheet.pointing)'s `formatReference`
/// gets it before the pointer is written.
export interface PointerTarget extends Omit<FormulaReference, "from" | "to" | "key" | "colorIndex"> {
  /// A single cell, a range of cells, or whole columns or rows. Kinds
  /// may be added in a minor version.
  kind: ParsedReference["kind"]
  /// The cells it covers.
  range: CellRange
  /// The end the range started from, as written.
  anchor: ReferenceEnd
  /// The end that moves when the range extends, as written.
  head: ReferenceEnd
}

/// The reference being pointed at, which is also among
/// [`formulaReferences`](#codemirror-spreadsheet.formulaReferences)'s.
export interface Pointer extends PointerTarget, Pick<FormulaReference, "from" | "to" | "key" | "colorIndex"> {}

/// A move of the pointer, as
/// [`pointing`](#codemirror-spreadsheet.pointing)'s `move` option
/// gets it.
export interface PointerMove extends GridStep {
  /// The sheet the pointer is on.
  sheet: string | null
  /// Its table, as in Numbers.
  table: string | null
}

type SheetSize = (state: EditorState, sheet: string | null) => number

export interface PointingConfig {
  /// How many rows the pointer can reach on the given sheet. The
  /// dialect's `maxRows` bounds it. Defaults to that bound.
  maxRows?: number | SheetSize
  /// How many columns the pointer can reach on the given sheet. The
  /// dialect's `maxColumns` bounds it. Defaults to that bound.
  maxColumns?: number | SheetSize
  /// Where an arrow key takes the pointer, such as over hidden rows.
  /// Defaults to one cell, or with `jump`, the edge of the data.
  move?: ((state: EditorState, from: CellPosition, move: PointerMove) => CellPosition) | null
  /// Whether a cell holds data, so that Ctrl-arrow stops at the edge
  /// of the data rather than the sheet's. This may inspect every cell
  /// up to the edge. For a large sparse grid, use `move` to jump with
  /// the grid's own index. Defaults to null, where Ctrl-arrow goes
  /// to the sheet's edge.
  filled?: ((state: EditorState, cell: CellPosition, on: {sheet: string | null, table: string | null}) => boolean) | null
  /// The text written for a pointed reference, or null for the
  /// default. It should be pure. Defaults to null, which writes
  /// references as the dialect does.
  formatReference?: ((state: EditorState, reference: PointerTarget) => string | null) | null
  /// The mode a new state starts in, such as `"enter"` for an editor
  /// made when typing starts an entry. Defaults to `"ready"`.
  mode?: SettableMode
  /// Stores the entry. Called for Enter, Tab, the arrow keys that end
  /// the entry, and
  /// [`commitFormulaWith`](#codemirror-spreadsheet.commitFormulaWith)'s
  /// commands, except on an entry the app won't end, such as `=1+` in
  /// Google Sheets or `=Sheet1!` in Numbers, which keeps the key.
  /// Without it, those keys go on. Return or resolve to true once the
  /// entry is stored, or false to keep it open. The state is
  /// read-only while a promise is pending. A transaction that edits
  /// the document or replaces the request aborts a pending `signal`.
  /// Replacing the state with
  /// [`setState`](#view.EditorView.setState) leaves the signal alone.
  /// An answer only ends the entry that requested it.
  commit?: ((view: EditorView, step: CommitStep, signal: AbortSignal) => boolean | Promise<boolean>) | null
  /// Called in ready mode for Enter, Tab and the arrow keys, to move
  /// the active cell. Return false, or leave it out, to let the key go
  /// on.
  navigate?: ((view: EditorView, step: CommitStep) => boolean) | null
  /// Called for Escape. Answer as for `commit`: true once the entry
  /// is discarded. Without it, Escape goes on to the next binding.
  cancel?: ((view: EditorView, signal: AbortSignal) => boolean | Promise<boolean>) | null
  /// Whether to bind the keys of the dialect's
  /// [`editing`](#codemirror-spreadsheet.SpreadsheetDialectSpec.editing)
  /// app, such as
  /// [`excelKeymap`](#codemirror-spreadsheet.excelKeymap), at
  /// [`Prec.highest`](#state.Prec.highest), and
  /// [`entryHistoryKeymap`](#codemirror-spreadsheet.entryHistoryKeymap)
  /// at [`Prec.lowest`](#state.Prec.lowest). Defaults to true. Set it
  /// to false to bind your own keys to the exported commands.
  defaultKeymap?: boolean
}

type ResolvedPointingConfig = Required<Omit<PointingConfig, "maxRows" | "maxColumns">> &
  {maxRows: SheetSize, maxColumns: SheetSize}

function sizeFunction(size: number | SheetSize | undefined): SheetSize | undefined {
  return typeof size == "number" ? () => size : size
}

function sizedConfig(config: PointingConfig): Partial<ResolvedPointingConfig> {
  return {...config, maxRows: sizeFunction(config.maxRows), maxColumns: sizeFunction(config.maxColumns)}
}

function smaller(a: SheetSize, b: SheetSize): SheetSize {
  return (state, sheet) => Math.min(a(state, sheet), b(state, sheet))
}

const anySize: SheetSize = () => Infinity

export const pointingConfig = Facet.define<PointingConfig, ResolvedPointingConfig>({
  combine: configs => combineConfig<ResolvedPointingConfig>(configs.map(sizedConfig), {
    maxRows: anySize,
    maxColumns: anySize,
    move: null,
    filled: null,
    formatReference: null,
    mode: "ready",
    commit: null,
    navigate: null,
    cancel: null,
    defaultKeymap: true
  }, {
    maxRows: smaller,
    maxColumns: smaller,
    defaultKeymap: (a, b) => a && b
  })
})
