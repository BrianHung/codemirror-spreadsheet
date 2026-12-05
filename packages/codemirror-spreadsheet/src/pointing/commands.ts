import { closeCompletion, completionStatus } from "@codemirror/autocomplete";
import { formulaTree } from "../tree";
import { EditorSelection, type EditorState, type TransactionSpec } from "@codemirror/state";
import { type Command, EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import type { CellCorner, CellPosition } from "lezer-spreadsheet";
import { formulaSheet, readOrigin, readOption, sameSheet, sameSheetIn, sheetNamed, spreadsheetConfig } from "../config";
import { isFormula } from "../formula";
import type { CellRange } from "../parse-reference";
import { gridSize, pointingConfig } from "./config";
import { FormulaEvent, FormulaMode } from "./modes";
import { canStartOperand, followsOperandStart } from "../operand";
import { placedReferenceAt, referenceAt } from "./reference-at";
import { isSingleCell, pointedText, samePosition, toCorner, toPosition } from "./reference-text";
import { arrowsOnlyPoint, getFormulaMode, isAtCaret, modeEvent, pointingState, setPointed } from "./state";
import type { GridStep, PlacedReference, PointedReference, PointerSource, PointerSpan, TextSpan, WriteTarget } from "./types";

const completionOwnsKeys = (state: EditorState) => {
  const status = completionStatus(state);
  return status === "active" || (status === "pending" && formulaTree(state).resolveInner(state.selection.main.head, -1).name === "Name");
};

const clampIndex = (index: number, size: number) => Math.max(0, Math.min(size - 1, Math.round(index) || 0));

function clampCell(state: EditorState, cell: CellPosition, sheet: string | null = null): CellPosition {
  const { rows, columns } = gridSize(state, sheet);
  return { row: clampIndex(cell.row, rows), column: clampIndex(cell.column, columns) };
}

const originCell = (state: EditorState) => clampCell(state, readOrigin(state));

export const replacing = (pointed: PlacedReference): WriteTarget => ({ pointed, from: pointed.from, to: pointed.to });

// A whole-column or whole-row reference shows one axis, and the pointer keeps no flag its text does not show.
function shownFlags(reference: PointedReference): PointedReference {
  if (reference.span === "cells") return reference;
  const hidden = reference.span === "columns" ? "rowAbsolute" : "columnAbsolute";
  return { ...reference, anchor: { ...reference.anchor, [hidden]: false }, head: { ...reference.head, [hidden]: false } };
}

export function writeReference(state: EditorState, target: WriteTarget, written: PointedReference, source: PointerSource): TransactionSpec {
  const reference = shownFlags({ ...written, operator: written.operator ?? target.pointed?.operator });
  const text = pointedText(state, reference);
  const lead = target.lead ?? "";
  const from = target.from + lead.length;
  const to = from + text.length;
  return {
    changes: { from: target.from, to: target.to, insert: lead + text },
    selection: EditorSelection.cursor(to),
    annotations: setPointed.of({ pointed: { ...reference, from, to }, source }),
    effects: EditorView.announce.of(isSingleCell(reference) ? text : state.phrase("$ selected", text)),
    userEvent: "input.type.point",
    scrollIntoView: true,
  };
}

const sameCorner = (a: CellCorner, b: CellCorner) =>
  samePosition(a, b) && a.rowAbsolute === b.rowAbsolute && a.columnAbsolute === b.columnAbsolute;

export function point(view: EditorView, target: WriteTarget, written: PointedReference, source: PointerSource): void {
  const { pointed } = target;
  const reference = shownFlags(written);
  const unchanged =
    pointed &&
    pointed.span === reference.span &&
    sameSheetIn(view.state, pointed.sheet, reference.sheet) &&
    pointed.sheetTo === reference.sheetTo &&
    sameCorner(pointed.anchor, reference.anchor) &&
    sameCorner(pointed.head, reference.head);
  if (!unchanged) view.dispatch(writeReference(view.state, target, reference, source));
}

// A selection of a whole reference, or of the part after its sheet, is the reference a click replaces.
function selectedReference(state: EditorState, { from, to }: TextSpan): TextSpan | null {
  const whole = referenceAt(state, to);
  if (!whole || whole.to !== to) return null;
  const afterSheet = from > whole.from && state.sliceDoc(from - 1, from) === "!" && formulaTree(state).resolveInner(from, 1).from === from;
  return from === whole.from || afterSheet ? whole : null;
}

// Whatever a reference is written over, it must stand where an operand can start.
function writeTarget(state: EditorState, source: PointerSource): WriteTarget | null {
  const target = targetAt(state, source);
  return target && followsOperandStart(state, target.from) ? target : null;
}

function targetAt(state: EditorState, source: PointerSource): WriteTarget | null {
  const field = state.field(pointingState, false);
  const caret = state.selection.main;
  if (!field || state.readOnly) return null;
  if (!caret.empty) {
    const selected = source === "mouse" && field.mode !== FormulaMode.Ready ? selectedReference(state, caret) : null;
    return selected && { pointed: null, from: selected.from, to: selected.to };
  }
  if (field.pointed && isAtCaret(field.pointed, caret)) return replacing(field.pointed);
  const caretOwnsKeys = field.mode === FormulaMode.Edit && source === "key";
  if (field.mode === FormulaMode.Ready || caretOwnsKeys) return null;
  return canStartOperand(state, caret.head) ? { pointed: null, from: caret.head, to: caret.head } : null;
}

// A separator after the pointer starts another argument, or where the dialect has them, another part of a union.
function takesAnother(state: EditorState, pos: number): boolean {
  for (let node: SyntaxNode | null = formulaTree(state).resolveInner(pos, -1); node; node = node.parent) {
    if (node.name === "ArgList") return true;
    if (node.name === "ParenthesizedReference" || node.name === "UnionReference")
      return state.facet(spreadsheetConfig).dialect.referenceOperators;
    if (node.name === "ParenthesizedExpression" || node.name === "ArrayConstant") return false;
  }
  return false;
}

const cannotAdd = (state: EditorState, target: WriteTarget, add: boolean | undefined) =>
  !!add && !!target.pointed && !takesAnother(state, target.to);

/** Whether a click on the grid would point now, or with `add`, whether {@link pointAt} could add a reference. */
export function canPoint(state: EditorState, options: { add?: boolean | undefined } = {}): boolean {
  const target = writeTarget(state, "mouse");
  return !!target && !cannotAdd(state, target, options.add);
}

const towardEdge = (from: number, step: number) => (step < 0 ? 0 : step > 0 ? Infinity : from);

const arrowCommits = (state: EditorState) =>
  !isFormula(state) || (state.facet(spreadsheetConfig).commitOnArrow === "unpointed" && !state.field(pointingState, false)?.hasPointed);

// Moving along a whole column keeps it whole, and likewise a row; any other move points at cells.
const spanAfter = (pointed: PointedReference | null, movesRow: boolean, movesColumn: boolean): PointerSpan =>
  pointed?.span === "columns" && !movesRow ? "columns" : pointed?.span === "rows" && !movesColumn ? "rows" : "cells";

const movedTo = (state: EditorState, cell: CellPosition, from: CellCorner | undefined) =>
  toCorner(cell, state.facet(spreadsheetConfig).keepAbsolute ? from : undefined);

/** Moves the pointer by the given rows and columns, or toward the edge with `jump`, and extends the range with `extend`. Where nothing can be pointed at, it may commit. */
export function pointBy(
  rows: number,
  columns: number,
  options: { extend?: boolean | undefined; jump?: boolean | undefined } = {},
): Command {
  const { extend = false, jump = false } = options;
  const step: GridStep = { rows, columns };
  return (view) => {
    const { state } = view;
    if (state.readOnly) return false;
    if (rows !== 0 && completionOwnsKeys(state)) return true;
    const target = writeTarget(state, "key");
    if (!target) {
      const mode = getFormulaMode(state);
      if (mode === FormulaMode.Ready || (mode === FormulaMode.Enter && !jump && arrowCommits(state)))
        return commitFormula({ ...step, ...(extend && { extend }), ...(jump && { jump }) })(view);
      return mode === FormulaMode.Enter && arrowsOnlyPoint(state);
    }
    const { pointed } = target;
    const sheet = pointed?.sheet ?? null;
    const origin = originCell(state);
    const corner = extend ? pointed?.head : pointed?.anchor;
    const from = corner ? toPosition(corner) : origin;
    const defaultMove = jump
      ? { row: towardEdge(from.row, rows), column: towardEdge(from.column, columns) }
      : { row: from.row + rows, column: from.column + columns };
    const to = state.facet(pointingConfig).move?.(from, { state, rows, columns, sheet, extend, jump }) ?? defaultMove;
    const head = movedTo(state, clampCell(state, to, sheet), corner);
    const anchor = !extend ? head : pointed ? movedTo(state, pointed.anchor, pointed.anchor) : toCorner(origin);
    point(
      view,
      target,
      { anchor, head, sheet, sheetTo: pointed?.sheetTo ?? null, span: spanAfter(pointed, rows !== 0, columns !== 0) },
      "key",
    );
    return true;
  };
}

const hasSheetRanges = (state: EditorState) => state.facet(spreadsheetConfig).dialect.referenceOperators;

/** Moves the pointer to the next or previous sheet in `sheets`, or extends it across them with `extend` where the dialect allows. */
export function pointSheet(direction: 1 | -1, options: { extend?: boolean | undefined } = {}): Command {
  return (view) => {
    const { state } = view;
    const extend = !!options.extend && hasSheetRanges(state);
    const target = writeTarget(state, "key");
    const sheets = readOption(state.facet(spreadsheetConfig).sheets, state);
    if (!target || !sheets.length) return false;
    const { pointed } = target;
    const ownSheet = formulaSheet(state);
    const startSheet = pointed?.sheet ?? ownSheet;
    const currentSheet = (extend && pointed?.sheetTo) || startSheet;
    const index = sheets.findIndex((name) => sameSheet(name, currentSheet));
    const firstStop = direction > 0 ? 0 : sheets.length - 1;
    const nextSheet = sheets[index < 0 ? firstStop : clampIndex(index + direction, sheets.length)]!;
    const collapses3D = pointed?.sheetTo && !extend;
    if (sameSheet(nextSheet, currentSheet) && !collapses3D) return true;
    const is3D = extend && startSheet !== null && !sameSheet(nextSheet, startSheet);
    const sheet = is3D ? (pointed?.sheet ?? null) : sameSheet(nextSheet, ownSheet) ? null : nextSheet;
    const origin = originCell(state);
    const cornerOnSheet = (end: "anchor" | "head") => movedTo(state, clampCell(state, pointed?.[end] ?? origin, sheet), pointed?.[end]);
    point(
      view,
      target,
      {
        anchor: cornerOnSheet("anchor"),
        head: cornerOnSheet("head"),
        sheet,
        sheetTo: is3D ? nextSheet : null,
        span: pointed?.span ?? "cells",
      },
      "key",
    );
    return true;
  };
}

function pointerOrOrigin(state: EditorState, target: WriteTarget): PointedReference {
  const cell = toCorner(originCell(state));
  return target.pointed ?? { anchor: cell, head: cell, sheet: null, sheetTo: null, span: "cells" };
}

/** Widens the pointer to whole columns or rows. */
export function pointWhole(span: "columns" | "rows"): Command {
  return (view) => {
    const target = writeTarget(view.state, "key");
    if (!target) return false;
    const { anchor, head, ...pointed } = pointerOrOrigin(view.state, target);
    const widened = { anchor: movedTo(view.state, anchor, anchor), head: movedTo(view.state, head, head) };
    point(view, target, { ...pointed, ...widened, span }, "key");
    return true;
  };
}

/** Moves the pointer to the first column of its row, or to the first cell with `toFirstCell`. Where nothing can be pointed at, it may commit. */
export function pointHome(options: { extend?: boolean | undefined; toFirstCell?: boolean | undefined } = {}): Command {
  return (view) => {
    const target = writeTarget(view.state, "key");
    if (!target) {
      const leaves =
        !options.extend && !options.toFirstCell && getFormulaMode(view.state) === FormulaMode.Enter && arrowCommits(view.state);
      return leaves && commitFormula({ rows: 0, columns: 0, key: "home" })(view);
    }
    const pointed = pointerOrOrigin(view.state, target);
    const corner = options.extend ? pointed.head : pointed.anchor;
    const head = movedTo(view.state, { row: options.toFirstCell ? 0 : corner.row, column: 0 }, corner);
    const anchor = options.extend ? movedTo(view.state, pointed.anchor, pointed.anchor) : head;
    point(view, target, { ...pointed, anchor, head, span: spanAfter(target.pointed, !!options.toFirstCell, true) }, "key");
    return true;
  };
}

const wholeSpan = (cell: CellPosition | CellRange): PointerSpan | undefined =>
  !("startRow" in cell) ? undefined : cell.endRow === Infinity ? "columns" : cell.endColumn === Infinity ? "rows" : undefined;

/**
 * Points at a cell or range, as a click on the grid does, and focuses the editor. A range that ends at `Infinity` is whole
 * columns or rows, as `getReferences` gives them. `add` writes another argument after the pointer, or in Excel another part
 * of a union. Returns false where no reference can go.
 */
export function pointAt(
  view: EditorView,
  cell: CellPosition | CellRange,
  options: {
    extend?: boolean | undefined;
    add?: boolean | undefined;
    sheet?: string | null | undefined;
    sheetTo?: string | null | undefined;
    span?: PointerSpan | undefined;
  } = {},
): boolean {
  const { state } = view;
  const current = writeTarget(state, "mouse");
  if (!current || cannotAdd(state, current, options.add)) return false;
  const adds = options.add && current.pointed;
  const target: WriteTarget = adds
    ? { pointed: null, from: current.to, to: current.to, lead: state.facet(spreadsheetConfig).dialect.argumentSeparator }
    : current;
  const { pointed } = target;
  const [start, end] =
    "startRow" in cell
      ? [
          { row: cell.startRow, column: cell.startColumn },
          { row: cell.endRow, column: cell.endColumn },
        ]
      : [cell, cell];
  const requestedSheet = sheetNamed(state, options.sheet ?? null);
  const clicked = sameSheet(requestedSheet, formulaSheet(state)) ? null : requestedSheet;
  const extended = options.extend && pointed && sameSheetIn(state, pointed.sheet, clicked) ? pointed : null;
  const sheet = extended ? extended.sheet : clicked;
  const head = movedTo(state, clampCell(state, end, sheet), pointed?.head);
  const anchor = extended
    ? movedTo(state, extended.anchor, extended.anchor)
    : movedTo(state, clampCell(state, start, sheet), pointed?.anchor);
  const sheetTo = !hasSheetRanges(state)
    ? null
    : options.sheetTo !== undefined
      ? sheetNamed(state, options.sheetTo)
      : (extended?.sheetTo ?? null);
  point(view, target, { anchor, head, sheet, sheetTo, span: options.span ?? wholeSpan(cell) ?? extended?.span ?? "cells" }, "mouse");
  view.focus();
  return true;
}

const isEditing = (state: EditorState) => !state.readOnly && (getFormulaMode(state) ?? FormulaMode.Ready) !== FormulaMode.Ready;

function dispatchModeEvent(view: EditorView, event: FormulaEvent): void {
  view.dispatch({ effects: modeEvent.of(event) });
}

/** Calls the `commit` option while editing and returns to ready mode once it stores the entry. In ready mode it calls `navigate`. */
export function commitFormula(direction: GridStep = { rows: 0, columns: 0 }): Command {
  return (view) => {
    const { commit, navigate } = view.state.facet(pointingConfig);
    if (view.state.readOnly) return false;
    if (!isEditing(view.state)) return !!navigate?.(view, direction);
    if (!commit) return false;
    if (direction.key && completionStatus(view.state) === "pending" && completionOwnsKeys(view.state)) return true;
    if (commit(view, direction)) {
      closeCompletion(view);
      dispatchModeEvent(view, FormulaEvent.Commit);
    }
    return true;
  };
}

/** Calls the `cancel` option while editing and returns to ready mode once it throws the entry away. */
export const cancelFormula: Command = (view) => {
  const { cancel } = view.state.facet(pointingConfig);
  if (!isEditing(view.state) || !cancel) return false;
  if (!cancel(view)) return true;
  closeCompletion(view);
  dispatchModeEvent(view, FormulaEvent.Cancel);
  return true;
};

/** Inserts a line break while editing. */
export const insertLineBreak: Command = (view) => {
  if (!isEditing(view.state)) return false;
  view.dispatch(view.state.replaceSelection(view.state.lineBreak), { userEvent: "input", scrollIntoView: true });
  return true;
};

function repoint(view: EditorView): boolean {
  const { state } = view;
  const caret = state.selection.main;
  const repoints =
    state.facet(spreadsheetConfig).repointOnToggle && getFormulaMode(state) === FormulaMode.Enter && caret.empty && !state.readOnly;
  const pointed = repoints ? placedReferenceAt(state, caret.head) : null;
  if (pointed) view.dispatch({ selection: EditorSelection.cursor(pointed.to), annotations: setPointed.of({ pointed, source: "key" }) });
  return !!pointed;
}

/** Switches between enter and edit mode. With `repointOnToggle`, in enter mode it points at the reference under the caret. Bound to F2. */
export const toggleFormulaMode: Command = (view) => {
  if (getFormulaMode(view.state) === null || view.state.readOnly) return false;
  if (repoint(view)) return true;
  dispatchModeEvent(view, FormulaEvent.Toggle);
  repoint(view);
  return true;
};
