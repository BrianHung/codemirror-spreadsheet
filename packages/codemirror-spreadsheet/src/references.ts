import { formulaTree } from "./tree";
import { type EditorState, type Extension, Facet, StateField, type TransactionSpec } from "@codemirror/state";
import { Decoration, EditorView } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import type { AxisPosition } from "lezer-spreadsheet";
import { defaultReferenceColors, formulaSheet, type NameSpec, readNames, readNotation, sheetNamed, spreadsheetConfig } from "./config";
import { onChange } from "./listener";
import {
  ascending,
  type CellRange,
  formatEnd,
  type ParsedReference,
  parseEnd,
  parseReference,
  rangeOperator,
  splitRange,
} from "./parse-reference";
import { isLocalName } from "./scope";
import { parseSheetPrefix, sheetPrefixOf } from "./sheet-name";

/** A reference in the formula. */
export interface FormulaReference {
  /** What it refers to: cells, columns or rows, a spilled range such as `A1#`, a defined name, or a table. New kinds may be added in minor versions. */
  kind: ParsedReference["kind"] | "spill" | "name" | "structured";
  /** Its sheet. A reference without a prefix is on the formula's sheet. */
  sheet: string | null;
  /** The last sheet of a range across sheets, or null. */
  sheetTo: string | null;
  /** The workbook its prefix names, or null. */
  file: string | null;
  /** The cells it covers, or null when they are not known, as for a table or a name without `refersTo`. A spill covers its anchor cell. */
  range: CellRange | null;
  /** Where it starts in the text. */
  from: number;
  /** Where it ends in the text. */
  to: number;
  text: string;
  /** An opaque key, the same for references to the same cells, which share a color. */
  key: string;
  color: string;
  /** Its place in the palette, counting up for each new key. */
  colorIndex: number;
}

const referenceColors: Facet<readonly string[], readonly string[]> = /* @__PURE__ */ Facet.define({
  combine: (values) => values[0] ?? defaultReferenceColors,
});

const isIndex = (index: number, size: number) => Number.isInteger(index) && index >= 0 && index < size;

/** A change that rewrites the reference to cover the given cells, keeping its prefix and `$` signs. Returns null for a name, a table, or cells its shape cannot cover. */
export function moveReference(state: EditorState, reference: FormulaReference, range: CellRange): TransactionSpec | null {
  if (!reference.range || reference.kind === "name") return null;
  const notation = readNotation(state);
  const spill = reference.kind === "spill" ? "#" : "";
  const text = spill ? reference.text.slice(0, -1) : reference.text;
  const { rest } = parseSheetPrefix(text);
  const prefix = text.slice(0, text.length - rest.length);
  const ends = splitRange(rest).map((end) => parseEnd(parseSheetPrefix(end).rest, notation));
  const moved = (axis: "row" | "column", a: number, b: number, size: number): [AxisPosition?, AxisPosition?] | null => {
    const [from, to] = ascending(a, b);
    const written = ends.flatMap((end) => end?.[axis] ?? []).sort((x, y) => x.index - y.index);
    if (ends.length === 1 && written.length) written.push(written[0]!);
    const [low, high] = written;
    const fits = high ? isIndex(to, size) : to === Infinity;
    if (!fits || (low && !isIndex(from, size))) return null;
    return [low && { ...low, index: from }, high && { ...high, index: to }];
  };
  const rows = moved("row", range.startRow, range.endRow, notation.rows);
  const columns = moved("column", range.startColumn, range.endColumn, notation.columns);
  if (ends.includes(null) || !rows || !columns) return null;
  const first = formatEnd({ row: rows[0], column: columns[0] }, notation);
  const last = formatEnd({ row: rows[1], column: columns[1] }, notation);
  const oneEnd = first === last && (ends.length === 1 || (reference.kind !== "columns" && reference.kind !== "rows"));
  const operator = rangeOperator.exec(rest)?.[0] ?? ":";
  return {
    changes: { from: reference.from, to: reference.to, insert: prefix + (oneEnd ? first : first + operator + last) + spill },
    userEvent: "input.reference",
  };
}

const referenceNodes = new Set([
  "SpillReference",
  "Cell",
  "ColumnRange",
  "RowRange",
  "RangeReference",
  "QualifiedReference",
  "StructuredReference",
  "Name",
]);

type FoundReference = Pick<FormulaReference, "kind" | "sheet" | "sheetTo" | "file" | "range">;

const noReferences: readonly FormulaReference[] = [];
const noPrefix: Pick<FormulaReference, "sheet" | "sheetTo" | "file"> = { sheet: null, sheetTo: null, file: null };
const withoutRange = (kind: "name" | "structured", prefix = noPrefix): FoundReference => ({ kind, ...prefix, range: null });

function findReferences(state: EditorState): readonly FormulaReference[] {
  const palette = state.facet(referenceColors);
  const colors = palette.length ? palette : defaultReferenceColors;
  let names: Map<string, NameSpec> | null = null;
  const nameSpec = (name: string) => {
    names ??= new Map(readNames(state).map((spec) => [spec.name.toUpperCase(), spec]));
    return names.get(name.toUpperCase());
  };
  const notation = readNotation(state);
  const sheetRanges = state.facet(spreadsheetConfig).dialect.referenceOperators;
  const ownSheet = formulaSheet(state);
  const located = (found: FoundReference): FoundReference => {
    const onOwnSheet = found.range && !found.file && !found.sheet;
    return { ...found, sheet: onOwnSheet ? ownSheet : sheetNamed(state, found.sheet), sheetTo: sheetNamed(state, found.sheetTo) };
  };

  const named = (name: string): FoundReference | null => {
    const spec = nameSpec(name);
    const refersTo = spec?.refersTo && parseReference(spec.refersTo, notation);
    if (!refersTo) return null;
    const [sheet, sheetTo = null] = sheetRanges && refersTo.sheet ? refersTo.sheet.split(":") : [refersTo.sheet];
    return { ...refersTo, kind: "name", sheet, sheetTo };
  };
  const parseNode = (node: SyntaxNodeRef, text: string): FoundReference | null => {
    if (node.name === "SpillReference") {
      const anchor = parseReference(text.slice(0, -1), notation);
      const { to, ...prefix } = sheetPrefixOf(node.node, state);
      return anchor?.kind === "cell" ? { ...anchor, ...prefix, kind: "spill" } : null;
    }
    if (node.name === "Name") return isLocalName(state, node.node) ? null : (named(text) ?? (nameSpec(text) ? withoutRange("name") : null));
    if (node.name === "RangeReference" && node.node.getChild("Name")) return null;
    const { to, ...prefix } = sheetPrefixOf(node.node, state);
    const parsed = parseReference(text, notation);
    if (parsed) return { ...parsed, ...prefix };
    if (node.name === "StructuredReference") return withoutRange("structured");
    if (node.name !== "QualifiedReference" || node.node.lastChild?.name !== "Name") return null;
    return named(state.sliceDoc(to, node.to)) ?? withoutRange("name", prefix);
  };

  const references: FormulaReference[] = [];
  const colorIndexOf = new Map<string, number>();
  formulaTree(state).iterate({
    enter(node) {
      if (!referenceNodes.has(node.name)) return;
      const text = state.sliceDoc(node.from, node.to);
      const found = parseNode(node, text);
      if (!found) return;
      const parsed = located(found);
      const { range, sheet, file } = parsed;
      const cells = range ? `${range.startRow},${range.startColumn},${range.endRow},${range.endColumn}` : text.replace(/^.*!/, "");
      const key = `${file ?? ""}!${sheet ?? ""}:${parsed.sheetTo ?? ""}!${cells}`.toUpperCase();
      const colorIndex = colorIndexOf.get(key) ?? colorIndexOf.size;
      colorIndexOf.set(key, colorIndex);
      references.push({ ...parsed, from: node.from, to: node.to, text, key, colorIndex, color: colors[colorIndex % colors.length] });
      return false;
    },
  });
  return references;
}

const sameCells = (a: FormulaReference, b: FormulaReference) =>
  a.text === b.text && a.color === b.color && a.key === b.key && a.kind === b.kind;
const sameReference = (a: FormulaReference, b: FormulaReference) => a.from === b.from && a.to === b.to && sameCells(a, b);

const sameReferences = (a: readonly FormulaReference[], b: readonly FormulaReference[]) =>
  a.length === b.length && a.every((reference, i) => sameReference(reference, b[i]));

const referenceState: StateField<readonly FormulaReference[]> = /* @__PURE__ */ StateField.define({
  create: findReferences,
  update(value, tr) {
    if (tr.selection && !tr.docChanged && !tr.reconfigured && !tr.effects.length) return value;
    const next = findReferences(tr.state);
    return sameReferences(value, next) ? value : next;
  },
  provide: (field) => [
    EditorView.decorations.compute([field], (state) =>
      Decoration.set(shown(state).map((reference) => referenceMark(reference, "cm-spreadsheet-reference"))),
    ),
    EditorView.decorations.compute([field, "selection"], (state) => {
      const active = shown(state).length ? getActiveReference(state) : null;
      return active ? Decoration.set(referenceMark(active, "cm-spreadsheet-reference-active")) : Decoration.none;
    }),
  ],
});

const shown = (state: EditorState) => (state.facet(referenceColors).length ? getReferences(state) : noReferences);

const referenceMark = (reference: FormulaReference, className: string) =>
  Decoration.mark({ class: className, attributes: { style: `--cm-spreadsheet-reference: ${reference.color}` } }).range(
    reference.from,
    reference.to,
  );

/** The reference the caret touches, or null. Always null when the selection is not empty. */
export function getActiveReference(state: EditorState): FormulaReference | null {
  const caret = state.selection.main;
  if (!caret.empty) return null;
  return getReferences(state).find((reference) => reference.from <= caret.head && caret.head <= reference.to) ?? null;
}

// An edit elsewhere moves the active reference in the text, not on the grid.
const sameActive = (a: FormulaReference | null, b: FormulaReference | null) => a === b || (!!a && !!b && sameCells(a, b));

/** Calls back when the active reference changes, but not when it only moves in the text. */
export function onActiveReferenceChange(callback: (reference: FormulaReference | null, view: EditorView) => void): Extension {
  return onChange(getActiveReference, callback, sameActive);
}

/** The references in the formula, in order. */
export function getReferences(state: EditorState): readonly FormulaReference[] {
  return state.field(referenceState, false) ?? noReferences;
}

/** Calls back when the references in the formula change. */
export function onReferencesChange(callback: (references: readonly FormulaReference[], view: EditorView) => void): Extension {
  return onChange(getReferences, callback);
}

const referenceTheme = /* @__PURE__ */ EditorView.baseTheme({
  ".cm-spreadsheet-reference, .cm-spreadsheet-reference span": {
    color: "var(--cm-spreadsheet-reference)",
  },
  ".cm-spreadsheet-reference-active": {
    backgroundColor: "color-mix(in srgb, var(--cm-spreadsheet-reference) 16%, transparent)",
    borderRadius: "2px",
  },
});

export function references(colors: readonly string[] | false | undefined): Extension {
  return [colors === undefined ? [] : referenceColors.of(colors || []), referenceState, referenceTheme];
}
