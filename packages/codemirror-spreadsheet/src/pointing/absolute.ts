import { formulaTree } from "../tree";
import { EditorSelection, type EditorState, type SelectionRange } from "@codemirror/state";
import { type Command, EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { type CellCorner, formatCell, formatColumn, formatRow, parseCell, parseColumn, parseRow } from "lezer-spreadsheet";
import { readNotation, spreadsheetConfig } from "../config";
import { rangeOperator, splitRange } from "../parse-reference";
import { replacing, writeReference } from "./commands";
import { FormulaMode } from "./modes";
import { isWholeRange, referenceAt } from "./reference-at";
import { getFormulaMode, isAtCaret, pointedReference } from "./state";
import type { PlacedReference, TextSpan } from "./types";

interface AbsoluteFlags {
  columnAbsolute: boolean;
  rowAbsolute: boolean;
}

interface CycledPart extends TextSpan {
  insert: string;
  cell?: CellCorner;
}

const nextAbsolute = ({ columnAbsolute, rowAbsolute }: AbsoluteFlags): AbsoluteFlags => ({
  columnAbsolute: !columnAbsolute,
  rowAbsolute: columnAbsolute === rowAbsolute,
});

// Each reference in the span steps on from its own state.
function cycledParts(state: EditorState, { from, to }: TextSpan): CycledPart[] {
  const notation = readNotation(state);
  const parts: CycledPart[] = [];
  formulaTree(state).iterate({
    from,
    to,
    enter(node) {
      if (node.type.isError) return false;
      const text = state.sliceDoc(node.from, node.to);
      if (node.name === "Cell") {
        const parsed = parseCell(text, notation);
        if (!parsed) return;
        const cell = { ...parsed, ...nextAbsolute(parsed) };
        parts.push({ from: node.from, to: node.to, cell, insert: formatCell(cell, notation) });
      } else if (isWholeRange(node.name)) {
        const [parse, format] = node.name === "ColumnRange" ? [parseColumn, formatColumn] : [parseRow, formatRow];
        const ends = splitRange(text).map((end) => parse(end, notation));
        if (ends.some((end) => end === null)) return;
        parts.push({
          from: node.from,
          to: node.to,
          insert: ends.map((end) => format({ ...end!, absolute: !end!.absolute }, notation)).join(rangeOperator.exec(text)?.[0] ?? ""),
        });
      }
    },
  });
  return parts;
}

// Where a colon is an operator, a typed range is two references and F4 cycles the one at the caret; otherwise it cycles the whole reference.
function typedSpanAt(state: EditorState, pos: number): TextSpan | null {
  if (state.facet(spreadsheetConfig).dialect.referenceOperators)
    for (const side of [-1, 1] as const)
      for (let node: SyntaxNode | null = formulaTree(state).resolveInner(pos, side); node; node = node.parent)
        if (node.name === "Cell" || isWholeRange(node.name)) return node;
  return referenceAt(state, pos);
}

function cyclePointed(view: EditorView, pointed: PlacedReference): boolean {
  const flag = pointed.span === "columns" ? "columnAbsolute" : "rowAbsolute";
  const cycled = (corner: CellCorner): CellCorner =>
    pointed.span === "cells" ? { ...corner, ...nextAbsolute(corner) } : { ...corner, [flag]: !pointed.head[flag] };
  const written = { ...pointed, anchor: cycled(pointed.anchor), head: cycled(pointed.head) };
  view.dispatch({ ...writeReference(view.state, replacing(pointed), written, "key"), userEvent: "input.point.absolute" });
  return true;
}

/** Cycles the `$` signs of the reference at the caret, or of each reference in the selection, through `$A$1`, `A$1`, `$A1` and `A1`. Bound to F4. */
export const cycleAbsolute: Command = (view) => {
  const { state } = view;
  if (getFormulaMode(state) === FormulaMode.Ready || state.readOnly) return false;
  const selection: SelectionRange = state.selection.main;
  const placed = pointedReference(state);
  if (placed && isAtCaret(placed, selection)) return cyclePointed(view, placed);

  const span: TextSpan | null = selection.empty ? typedSpanAt(state, selection.head) : selection;
  const parts = span ? cycledParts(state, span) : [];
  if (!span || !parts.length) return false;
  const changes = state.changes(parts);
  const to = changes.mapPos(span.to, 1);
  view.dispatch({
    changes,
    selection: selection.empty
      ? EditorSelection.cursor(changes.mapPos(selection.head, 1))
      : EditorSelection.range(changes.mapPos(span.from, -1), to),
    effects: EditorView.announce.of(changes.apply(state.doc).sliceString(changes.mapPos(span.from, -1), to)),
    userEvent: "input.point.absolute",
  });
  return true;
};
