import {
  acceptCompletion,
  closeCompletion,
  type CompletionContext,
  insertCompletionText,
  pickedCompletion,
  selectedCompletion,
  startCompletion,
  type Completion,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { formulaTree } from "./tree";
import { type EditorState, type Extension, Prec } from "@codemirror/state";
import { type EditorView, keymap } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { type Dialect, parseCell } from "lezer-spreadsheet";
import { findTable, readNames, readNotation, type ResolvedConfig, readOption, spreadsheetConfig, type TableSpec } from "./config";
import { isFormula } from "./formula";
import { formatSignature, type FunctionSpec } from "./functions";
import { helpLink } from "./help-link";
import { argumentHintAt } from "./hints";
import { canStartOperand, followsOperandStart, operandMayEndAt } from "./operand";
import { pointedReference } from "./pointing/state";
import { isLambdaArgs, localNames } from "./scope";
import { quoteSheetName } from "./sheet-name";

const wordOnly = /^[\p{L}_\\][\p{L}\p{N}_.\\?]*$/u;
const errorOnly = /^#[\p{L}\p{N}_/]*[!?]?$/u;

const wordTokens = new Set([
  "Name",
  "Cell",
  "Boolean",
  "ColumnRange",
  "RowRange",
  "ReservedName",
  "Function",
  "UserFunction",
  "RefFunction",
  "TableName",
]);
const errorTokens = new Set(["Error", "RefError"]);
const notCompletable = new Set(["String", "Number", "File", "FieldName"]);

function applyText(view: EditorView, completion: Completion, text: string, from: number, to: number) {
  view.dispatch({ ...insertCompletionText(view.state, text, from, to), annotations: pickedCompletion.of(completion) });
}

const wordChar = /[\p{L}\p{N}_.]/u;
const errorChar = /[\p{L}\p{N}_/!?]/u;

function wordEnd(state: EditorState, from: number, to: number, chars = wordChar): number {
  if (to === from) return to;
  while (to < state.doc.length && chars.test(state.sliceDoc(to, to + 1))) to++;
  return to;
}

const applyWithSuffix =
  (text: string, suffix: string, then?: (view: EditorView) => void, chars = wordChar): Completion["apply"] =>
  (view, completion, from, to) => {
    const end = wordEnd(view.state, from, to, chars);
    const follows = view.state.sliceDoc(end, end + suffix.length) === suffix;
    applyText(view, completion, follows ? text : text + suffix, from, end);
    then?.(view);
  };

const shorterFirst = (label: string) => Math.max(-30, 12 - label.length);
const lengthBoost = (state: EditorState, label: string) =>
  state.facet(spreadsheetConfig).completionOrder === "shortest" ? shorterFirst(label) : 0;

function functionCompletion(fn: FunctionSpec, separator: string, learnMore: string, shortestFirst: boolean): Completion {
  const { helpUrl } = fn;
  return {
    label: fn.name,
    type: "function",
    detail: fn.parameters ? formatSignature(fn, separator).slice(fn.name.length) : undefined,
    info: helpUrl ? () => functionInfo(fn.description, helpUrl, learnMore) : fn.description,
    boost: fn.boost ?? (shortestFirst ? shorterFirst(fn.name) : 0),
    apply: applyWithSuffix(fn.name, "("),
  };
}

const functionCompletionCache = new WeakMap<ResolvedConfig, { learnMore: string; completions: readonly Completion[] }>();

function functionCompletions(state: EditorState): readonly Completion[] {
  const config = state.facet(spreadsheetConfig);
  const learnMore = state.phrase("Learn more");
  const cached = functionCompletionCache.get(config);
  if (cached?.learnMore === learnMore) return cached.completions;
  const booleans = new Set(config.dialect.booleans.map((bool) => bool.toUpperCase()));
  const completions = config.functions
    .filter((fn) => !booleans.has(fn.name.toUpperCase()))
    .map((fn) => functionCompletion(fn, config.dialect.argumentSeparator, learnMore, config.completionOrder === "shortest"));
  functionCompletionCache.set(config, { learnMore, completions });
  return completions;
}

function functionInfo(description: string | undefined, helpUrl: string, learnMore: string): HTMLElement {
  const dom = document.createElement("div");
  if (description) dom.append(`${description} `);
  dom.append(helpLink(helpUrl, learnMore));
  return dom;
}

const localName = (dialect: Dialect, english: string) =>
  Object.entries(dialect.translations).find(([name]) => name.toUpperCase() === english.toUpperCase())?.[1] ?? english;

const tableItems = ["#All", "#Data", "#Headers", "#Totals"];
const thisRowItem = "#This Row";
const plainColumn = /^[\p{L}\p{N}_]+$/u;
const needsOwnBrackets = /[\t\n\r,:.[\]#'"{}$^&*+=\-></]/;

interface SpecifierPlace {
  from: number;
  to: number;
  nested: boolean;
  first: boolean;
  thisRow: boolean;
}

function specifierPlace(state: EditorState, reference: SyntaxNode, pos: number): SpecifierPlace | null {
  let depth = 0;
  let afterItem = false;
  const place = { from: pos, to: pos, nested: false, first: true, thisRow: false };
  for (const cursor = reference.cursor(); cursor.next() && cursor.from < pos; ) {
    const { name } = cursor;
    afterItem = name === "]";
    if (name === "[") depth++;
    else if (name === "]") depth--;
    else if (depth === 1 && (name === "Separator" || name === ":")) place.first = false;
    else if (name === "SpecialItem" && state.sliceDoc(cursor.from, cursor.to) === "@") place.thisRow = true;
    else if ((name === "ColumnName" || name === "SpecialItem") && cursor.to >= pos) {
      place.from = cursor.from;
      place.to = cursor.to;
    }
  }
  if (depth < 1 || afterItem) return null;
  return { ...place, nested: depth > 1 };
}

function columnCompletions(state: EditorState, table: TableSpec | undefined, place: SpecifierPlace): CompletionResult {
  const { dialect } = state.facet(spreadsheetConfig);
  const written = (text: string, plain: boolean): Completion["apply"] => {
    if (place.nested) return applyWithSuffix(text, "]");
    if (!place.first) return applyWithSuffix(`[${text}]`, "");
    return applyWithSuffix(plain ? text : `[${text}]`, "]");
  };
  const columns = (table?.columns ?? []).map(
    (name, i): Completion => ({
      label: name,
      type: "property",
      detail: state.phrase("column"),
      boost: Math.max(1, 99 - i),
      apply: written(name.replace(/['#[\]]/g, "'$&"), place.thisRow ? plainColumn.test(name) : !needsOwnBrackets.test(name)),
    }),
  );
  const labels = (dialect.tableShorthand ? [...tableItems, thisRowItem] : tableItems).map((label) => localName(dialect, label));
  const items =
    place.first && !place.thisRow
      ? labels.map((label): Completion => ({ label, type: "keyword", boost: -1, apply: written(label, true) }))
      : [];
  return { from: place.from, to: place.to, options: [...columns, ...items], validFor: /^(?![@ ])[^[\],:;]*$/ };
}

function tableCompletion(state: EditorState, table: TableSpec): Completion {
  return {
    label: table.name,
    type: "class",
    detail: state.phrase("table"),
    info: table.description,
    boost: lengthBoost(state, table.name),
    apply: applyWithSuffix(table.name, "[", startCompletion),
  };
}

interface OpenQuote {
  from: number;
  keep: boolean;
}

function openQuoteOf(node: SyntaxNode): SyntaxNode | null {
  for (let at: SyntaxNode | null = node.parent?.name === "SheetRange" ? node.parent : node; at; at = at.prevSibling)
    if (at.name === "'") return at.prevSibling ? null : at;
  return null;
}

function quotedSheetEnd(state: EditorState, to: number): number {
  const sheet = formulaTree(state).resolveInner(to, -1);
  const end = sheet.name === "SheetName" ? sheet.to : to;
  return state.sliceDoc(end, end + 1) === "'" ? end + 1 : end;
}

function sheetCompletion(state: EditorState, name: string, quote: OpenQuote | null): Completion {
  const quoted = name.replace(/'/g, "''");
  return {
    label: quote ? quoted : name,
    displayLabel: name,
    type: "namespace",
    detail: state.phrase("sheet"),
    apply(view, completion, from, to) {
      const { state } = view;
      let end = quote ? quotedSheetEnd(state, to) : wordEnd(state, from, to);
      if (state.sliceDoc(end, end + 1) === "!") end++;
      const text = quote?.keep ? `${quoted}'` : quoteSheetName(name);
      applyText(view, completion, `${text}!`, quote && !quote.keep ? quote.from : from, end);
    },
  };
}

// Accepted in the middle of a word, a completion replaces the rest of it.
const word = (completion: Completion, chars = wordChar): Completion => ({
  ...completion,
  apply: applyWithSuffix(completion.label, "", undefined, chars),
});

const localCompletions = (state: EditorState, pos: number) =>
  Array.from(localNames(state, pos), (label) => word({ label, type: "variable", boost: 90 }));

function valueCompletions(state: EditorState, pos: number): Completion[] {
  const hint = argumentHintAt(state, pos);
  const values = hint?.parameters.flatMap((index) => hint.spec?.parameters?.[index]?.values ?? []) ?? [];
  const { dialect } = state.facet(spreadsheetConfig);
  return values.map((item, i): Completion => {
    const { value, description } = typeof item === "string" ? { value: item, description: undefined } : item;
    return word({ label: localName(dialect, value), type: "enum", detail: description, boost: 99 - i });
  });
}

// A function or a sheet name alone is not a formula yet: accepting it adds its ( or !.
const completesWithSuffix = (completion: Completion) => completion.type === "function" || completion.type === "namespace";

function isAlreadyTyped(state: EditorState, completion: Completion): boolean {
  if (completesWithSuffix(completion)) return false;
  const { head } = state.selection.main;
  return state.sliceDoc(head - completion.label.length, head).toUpperCase() === completion.label.toUpperCase();
}

const referenceWords = new Set(["Cell", "ColumnRange", "RowRange"]);

function endsReference(state: EditorState): boolean {
  const { head } = state.selection.main;
  const node = formulaTree(state).resolveInner(head, -1);
  return referenceWords.has(node.name) && node.to === head;
}

export function leavesEnterToHost(state: EditorState, completion: Completion): boolean {
  return !state.facet(spreadsheetConfig).acceptOnEnter || isAlreadyTyped(state, completion) || endsReference(state);
}

export const completionKeys: Extension = /* @__PURE__ */ Prec.highest(
  /* @__PURE__ */ keymap.of([
    {
      key: "Enter",
      run(view) {
        const selected = selectedCompletion(view.state);
        if (selected && leavesEnterToHost(view.state, selected)) closeCompletion(view);
        return false;
      },
    },
    { key: "Tab", run: acceptCompletion },
  ]),
);

type CompletionTarget =
  | { kind: "columns"; place: SpecifierPlace; table: TableSpec | undefined }
  | { kind: "sheets"; from: number; quote: OpenQuote | null }
  | { kind: "errors"; from: number }
  | { kind: "names"; from: number }
  | { kind: "values"; from: number }
  | { kind: "anything"; from: number; isCell: boolean };

function completionTargetAt(state: EditorState, pos: number, explicit: boolean): CompletionTarget | null {
  const tree = formulaTree(state);
  const node = tree.resolveInner(pos, -1);
  const text = (from: number, to: number) => state.sliceDoc(from, to);

  let reference: SyntaxNode | null = node;
  while (reference && reference.name !== "StructuredReference") reference = reference.parent;
  const place = reference && specifierPlace(state, reference, pos);
  if (reference && place) {
    const tableName = reference.getChild("TableName");
    if (!tableName && reference.parent && isLambdaArgs(state, reference.parent)) return null;
    const table = findTable(state, tableName ? text(tableName.from, tableName.to) : undefined);
    return tableName || table ? { kind: "columns", place, table } : null;
  }
  const quote = openQuoteOf(node);
  if (quote || node.name === "SheetName") {
    const from = node.name === "SheetName" ? node.from : pos;
    return { kind: "sheets", from, quote: quote && { from: quote.from, keep: from > quote.to } };
  }
  if (errorTokens.has(node.name) || (node.name === "#" && node.parent?.name !== "SpillReference"))
    return { kind: "errors", from: node.from };

  if (explicit && node.name === "!") return operandMayEndAt(state, pos) ? { kind: "names", from: pos } : null;
  const isWord = wordTokens.has(node.name);
  const beforeSpace = tree.resolveInner(state.sliceDoc(0, pos).trimEnd().length, -1);
  const startsArgument =
    beforeSpace.parent?.name === "ArgList" && (beforeSpace.name === "(" || beforeSpace.name === "Separator") && operandMayEndAt(state, pos);
  if (!explicit && (startsArgument || node.name === "Number")) return { kind: "values", from: startsArgument ? pos : node.from };
  const offersUntyped = explicit && !notCompletable.has(node.name) && canStartOperand(state, pos);
  if (!isWord && !offersUntyped) return null;
  const from = isWord ? node.from : pos;
  const followsSheetPrefix = tree.resolveInner(from, -1).name === "!";
  if (isWord && !followsSheetPrefix && !followsOperandStart(state, from)) return null;
  return followsSheetPrefix ? { kind: "names", from } : { kind: "anything", from, isCell: node.name === "Cell" };
}

const nameCompletions = (state: EditorState) =>
  readNames(state).map((spec) =>
    word({
      label: spec.name,
      type: "variable",
      detail: spec.detail ?? spec.refersTo ?? state.phrase("name"),
      info: spec.description,
      boost: lengthBoost(state, spec.name),
    }),
  );

function generalCompletions(state: EditorState, pos: number, from: number, isCell: boolean): CompletionResult | null {
  const config = state.facet(spreadsheetConfig);
  const offered = [
    ...valueCompletions(state, pos),
    ...localCompletions(state, from),
    ...functionCompletions(state),
    ...nameCompletions(state),
    ...readOption(config.sheets, state).map((sheet) => sheetCompletion(state, sheet, null)),
    ...readOption(config.tables, state).map((table) => tableCompletion(state, table)),
    ...config.dialect.booleans.map((label) => word({ label, type: "constant" })),
  ];
  const seen = new Set<string>();
  const options = offered.filter((option) => !seen.has(option.label.toUpperCase()) && seen.add(option.label.toUpperCase()));
  const notation = readNotation(state);
  const typed = state.sliceDoc(from, pos).toUpperCase();
  const starts = (option: Completion) => option.label.toUpperCase().startsWith(typed);
  if (isCell) {
    const starting = options.filter(starts);
    return starting.length ? { from, options: starting } : null;
  }
  if (!typed) return { from, options, validFor: (word) => wordOnly.test(word) && !parseCell(word, notation) };
  const exact = (option: Completion) => option.label.toUpperCase() === typed;
  const byRank = (a: Completion, b: Completion) =>
    Number(exact(b)) - Number(exact(a)) || (b.boost ?? 0) - (a.boost ?? 0) || a.label.localeCompare(b.label);
  const containing =
    config.completionMatch === "substring" ? options.filter((option) => !starts(option) && option.label.toUpperCase().includes(typed)) : [];
  const matching = [...options.filter(starts).sort(byRank), ...containing.sort(byRank)];
  const getMatch = (option: Completion) => {
    const at = option.label.toUpperCase().indexOf(typed);
    return at < 0 ? [] : [at, at + typed.length];
  };
  return matching.length ? { from, options: matching, filter: false, getMatch } : null;
}

/** Completes functions, names, sheets, tables, columns, errors and argument values in a formula. */
export function spreadsheetCompletionSource(context: CompletionContext): CompletionResult | null {
  const { state, pos, view } = context;
  if (view && !view.hasFocus && !context.explicit) return null;
  if (state.readOnly || !isFormula(state) || pointedReference(state)?.to === pos) return null;
  const target = completionTargetAt(state, pos, context.explicit);
  if (!target) return null;
  const config = state.facet(spreadsheetConfig);

  switch (target.kind) {
    case "columns":
      return columnCompletions(state, target.table, target.place);
    case "sheets":
      return {
        from: target.from,
        options: readOption(config.sheets, state).map((name) => sheetCompletion(state, name, target.quote)),
        validFor: target.quote ? /^(?:[^']|'')*$/ : wordOnly,
      };
    case "errors": {
      const errors = [...config.dialect.errors, ...config.dialect.refErrors];
      return { from: target.from, options: errors.map((label) => word({ label, type: "constant" }, errorChar)), validFor: errorOnly };
    }
    case "names":
      return { from: target.from, options: nameCompletions(state), validFor: wordOnly };
    case "values": {
      const options = valueCompletions(state, pos);
      return options.length ? { from: target.from, options, validFor: /^[\p{L}\p{N}_.-]*$/u } : null;
    }
    case "anything":
      return generalCompletions(state, pos, target.from, target.isCell);
  }
}
