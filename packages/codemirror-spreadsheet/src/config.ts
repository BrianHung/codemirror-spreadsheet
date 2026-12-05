import type { autocompletion } from "@codemirror/autocomplete";
import { Facet, type EditorState } from "@codemirror/state";
import type { KeyBinding } from "@codemirror/view";
import { type CellPosition, defaultDialect, type Dialect, type ParserConfig, type ReferenceNotation } from "lezer-spreadsheet";
import { functionIndex, type FunctionSpec, translateFunctions } from "./functions";
import type { ArgumentHint } from "./hints";
import type { PointingConfig } from "./pointing/config";

/** A named range or constant the host defines. */
export interface NameSpec {
  name: string;
  /** What the name stands for, such as `Sheet1!$A$1:$A$9`. A reference here colors the name as one. */
  refersTo?: string | undefined;
  /** Shown beside the name in the completion list. */
  detail?: string | undefined;
  description?: string | undefined;
}

/** A table whose name and columns complete in structured references. */
export interface TableSpec {
  name: string;
  columns: readonly string[];
  description?: string | undefined;
}

/** A list, or a function of the state that returns one. A function is read again on any transaction but a move of the selection alone, so an empty `view.dispatch({})` has a change in it seen. */
export type Source<T> = readonly T[] | ((state: EditorState) => readonly T[]);

/** Builds the argument hint's element, or returns null for none. */
export type RenderArgumentHint = (hint: ArgumentHint, state: EditorState) => HTMLElement | null;

export interface SpreadsheetConfig {
  /** Any part of a dialect: separators, booleans, error names, and whether `A2:A` is an open range. Defaults to `defaultDialect`. */
  dialect?: Partial<Dialect> | undefined;
  /** Which text is a formula. Defaults to `"auto"`: text that starts with `=`, `+`, `-`, `@` or `{=`. */
  formula?: ParserConfig["formula"] | undefined;
  /** How cells are written. Defaults to `"A1"`. */
  referenceStyle?: ParserConfig["referenceStyle"] | undefined;
  /** The cell the formula is in, counted from zero. Pointing starts from it, and R1C1 references are relative to it. Defaults to A1. */
  origin?: CellPosition | ((state: EditorState) => CellPosition) | undefined;
  /** The sheet the formula is in. A reference without a prefix is on it. */
  sheet?: string | null | ((state: EditorState) => string | null) | undefined;
  /** Functions to complete and show hints for. The parser is built from this list, so it is fixed. */
  functions?: readonly FunctionSpec[] | undefined;
  /** Sheets to complete and point at, in tab order. */
  sheets?: Source<string> | undefined;
  /** Names to complete and color. */
  names?: Source<string | NameSpec> | undefined;
  /** Tables to complete in structured references. */
  tables?: Source<TableSpec> | undefined;
  /** The table the formula's cell is in, so that `[@Sales]` completes its columns. */
  table?: string | ((state: EditorState) => string | undefined) | undefined;
  /** The reference palette, or false to leave the text uncolored. `getReferences` lists the references either way. */
  referenceColors?: readonly string[] | false | undefined;
  /** Modes and pointing at cells: true, or their options. Without `commit` and `cancel`, Enter and Escape are left to other keys. Defaults to off. */
  pointing?: boolean | PointingConfig | undefined;
  /** false for no tooltip, or a function that builds its element. Defaults to true. */
  argumentHints?: boolean | RenderArgumentHint | undefined;
  /** Where the argument hint shows. Defaults to `"above"`. */
  argumentHintPosition?: "above" | "below" | undefined;
  /** Whether Escape closes the argument hint before it cancels the entry. Defaults to false. */
  escapeClosesArgumentHint?: boolean | undefined;
  /** Whether Enter accepts the selected completion. With false only Tab does, and Enter commits. Defaults to true. */
  acceptOnEnter?: boolean | undefined;
  /** Which entries an arrow key commits where no reference can go: any entry until it points, or only text. Defaults to `"unpointed"`. */
  commitOnArrow?: "unpointed" | "text" | undefined;
  /** Which names a typed word lists: those that start with it, or also those that contain it. Defaults to `"prefix"`. */
  completionMatch?: "prefix" | "substring" | undefined;
  /** Among equal matches, shorter function names first, or alphabetical. Defaults to `"shortest"`. */
  completionOrder?: "shortest" | "alphabetical" | undefined;
  /** Whether edit mode ends where a reference can go, so the arrow keys point again. Defaults to false. */
  pointAfterEdit?: boolean | undefined;
  /** The keys of pointing. Defaults to `pointingKeymap`; without `pointing`, only F4 acts. */
  keymap?: readonly KeyBinding[] | undefined;
  /** Whether moving the pointer keeps its `$` signs. Defaults to true. */
  keepAbsolute?: boolean | undefined;
  /** Whether F2 points at the reference under the caret. Defaults to false. */
  repointOnToggle?: boolean | undefined;
  /** Options for CodeMirror's `autocompletion()`, or false to supply your own around `spreadsheetCompletionSource`. Defaults to true. */
  autocomplete?: boolean | Parameters<typeof autocompletion>[0] | undefined;
  /** Whether brackets are matched. Defaults to true. */
  bracketMatching?: boolean | undefined;
  /** Whether the editor colors numbers, strings, functions and the rest. Defaults to true. */
  highlight?: boolean | undefined;
}

export const defaultReferenceColors: readonly string[] = ["#3b82f6", "#ef4444", "#a855f7", "#16a34a", "#db2777", "#ea580c", "#0d9488"];

export interface ResolvedConfig {
  dialect: Dialect;
  formula: NonNullable<ParserConfig["formula"]>;
  referenceStyle: NonNullable<ParserConfig["referenceStyle"]>;
  functions: readonly FunctionSpec[];
  functionsByName: Map<string, FunctionSpec>;
  sheets: Source<string>;
  names: Source<string | NameSpec>;
  tables: Source<TableSpec>;
  table: SpreadsheetConfig["table"];
  origin: SpreadsheetConfig["origin"];
  sheet: SpreadsheetConfig["sheet"];
  acceptOnEnter: boolean;
  commitOnArrow: "unpointed" | "text";
  repointOnToggle: boolean;
  pointAfterEdit: boolean;
  keepAbsolute: boolean;
  completionMatch: "prefix" | "substring";
  completionOrder: "shortest" | "alphabetical";
  hintClosesOnEscape: boolean;
  hintTooltip: boolean;
  hintRender: RenderArgumentHint | undefined;
  hintPosition: "above" | "below";
}

function resolveLocale(config: SpreadsheetConfig): { dialect: Dialect; functions: FunctionSpec[] } {
  const given = Object.entries(config.dialect ?? {}).filter(([, value]) => value !== undefined);
  const dialect: Dialect = { ...defaultDialect, ...Object.fromEntries(given) };
  const functions = translateFunctions(config.functions ?? [], dialect.translations);
  if (!dialect.builtInFunctions && functions.length) {
    dialect.builtInFunctions = functions.filter((fn) => !fn.userDefined).map((fn) => fn.name);
  }
  return { dialect, functions };
}

export function resolveConfig(config: SpreadsheetConfig = {}): ResolvedConfig {
  const { commitOnArrow = "unpointed", completionMatch = "prefix", completionOrder = "shortest" } = config;
  const { dialect, functions } = resolveLocale(config);
  const hints = config.argumentHints;
  return {
    dialect,
    formula: config.formula ?? "auto",
    referenceStyle: config.referenceStyle ?? "A1",
    functions,
    functionsByName: functionIndex(functions),
    sheets: config.sheets ?? [],
    names: config.names ?? [],
    tables: config.tables ?? [],
    table: config.table,
    origin: config.origin,
    sheet: config.sheet,
    acceptOnEnter: config.acceptOnEnter ?? true,
    commitOnArrow,
    repointOnToggle: config.repointOnToggle === true,
    pointAfterEdit: config.pointAfterEdit === true,
    keepAbsolute: config.keepAbsolute ?? true,
    completionMatch,
    completionOrder,
    hintClosesOnEscape: config.escapeClosesArgumentHint === true,
    hintTooltip: hints !== false,
    hintRender: typeof hints === "function" ? hints : undefined,
    hintPosition: config.argumentHintPosition ?? "above",
  };
}

const defaultConfig = /* @__PURE__ */ resolveConfig();

export const spreadsheetConfig = /* @__PURE__ */ Facet.define<ResolvedConfig, ResolvedConfig>({
  combine: (values) => values[0] ?? defaultConfig,
});

export function readOption<T, Args extends unknown[] = []>(
  option: T | ((state: EditorState, ...args: Args) => T),
  state: EditorState,
  ...args: Args
): T {
  return typeof option === "function" ? (option as (state: EditorState, ...args: Args) => T)(state, ...args) : option;
}

export function findTable(state: EditorState, name?: string): TableSpec | undefined {
  const { tables, table } = state.facet(spreadsheetConfig);
  const wanted = (name ?? readOption(table, state))?.toUpperCase();
  return wanted === undefined ? undefined : readOption(tables, state).find((spec) => spec.name.toUpperCase() === wanted);
}

export function readOrigin(state: EditorState): CellPosition {
  return readOption(state.facet(spreadsheetConfig).origin, state) ?? { row: 0, column: 0 };
}

export function formulaSheet(state: EditorState): string | null {
  return readOption(state.facet(spreadsheetConfig).sheet, state) ?? null;
}

export const sameSheet = (a: string | null, b: string | null) =>
  a === b || (a !== null && b !== null && a.toUpperCase() === b.toUpperCase());

/** Whether two sheets are the same, where null is the formula's own. */
export function sameSheetIn(state: EditorState, a: string | null, b: string | null): boolean {
  const own = formulaSheet(state);
  return sameSheet(a ?? own, b ?? own);
}

export function sheetNamed(state: EditorState, name: string | null): string | null {
  return (name && readOption(state.facet(spreadsheetConfig).sheets, state).find((sheet) => sameSheet(sheet, name))) ?? name;
}

export function readNotation(state: EditorState): ReferenceNotation & { rows: number; columns: number } {
  const { referenceStyle, dialect } = state.facet(spreadsheetConfig);
  return { style: referenceStyle, origin: readOrigin(state), rows: dialect.maxRows, columns: dialect.maxColumns };
}

export function readNames(state: EditorState): NameSpec[] {
  return readOption(state.facet(spreadsheetConfig).names, state).map((name) => (typeof name === "string" ? { name } : name));
}
