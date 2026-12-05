import { formulaTree } from "../tree";
import type { EditorState } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { readNotation } from "../config";
import { isFormula } from "../formula";
import { parseEnd, type ReferenceEnd, rangeOperator, splitRange } from "../parse-reference";
import { sheetPrefixOf } from "../sheet-name";
import { pointedText, referenceText, sheetPrefix } from "./reference-text";
import type { PlacedReference, PointerSpan } from "./types";

export const isWholeRange = (name: string) => name === "ColumnRange" || name === "RowRange";
const referenceParents = new Set(["RangeReference", "QualifiedReference", "SpillReference"]);

export function referenceAt(state: EditorState, pos: number): SyntaxNode | null {
  const tree = formulaTree(state);
  for (const side of [-1, 1] as const) {
    let node = tree.resolveInner(pos, side);
    const isPart = node.name === "Cell" || isWholeRange(node.name) || referenceParents.has(node.parent?.name ?? "");
    if (!isPart) continue;
    while (node.parent && referenceParents.has(node.parent.name)) node = node.parent;
    return node;
  }
  return null;
}

// A reference read from the text is pointed at only if pointing would write it back exactly as it is.
export function placedReferenceAt(state: EditorState, pos: number): PlacedReference | null {
  const node = isFormula(state) ? referenceAt(state, pos) : null;
  if (!node) return null;
  const notation = readNotation(state);
  const { sheet, sheetTo, file, to } = sheetPrefixOf(node, state);
  if (file !== null || sheetTo !== null) return null;
  const text = state.sliceDoc(to, node.to);
  const parts = splitRange(text);
  if (parts.length > 2) return null;
  const [anchor, head = anchor] = parts.map((part) => parseEnd(part, notation));
  const span = anchor && spanOf(anchor);
  if (!span || !head || spanOf(head) !== span) return null;
  const placed: PlacedReference = {
    anchor: cornerOf(anchor),
    head: cornerOf(head),
    span,
    sheet,
    sheetTo: null,
    operator: rangeOperator.exec(text)?.[0],
    from: node.from,
    to: node.to,
  };
  const read = state.sliceDoc(node.from, node.to).toUpperCase();
  const writes = (written: string) => written.toUpperCase() === read;
  return writes(pointedText(state, placed)) || writes(referenceText(placed, readNotation(state), sheetPrefix(state, placed)))
    ? placed
    : null;
}

const spanOf = ({ row, column }: ReferenceEnd): PointerSpan => (row && column ? "cells" : row ? "rows" : "columns");

const cornerOf = ({ row, column }: ReferenceEnd) => ({
  row: row?.index ?? 0,
  column: column?.index ?? 0,
  rowAbsolute: !!row?.absolute,
  columnAbsolute: !!column?.absolute,
});
