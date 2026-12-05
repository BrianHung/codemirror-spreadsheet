import { history, redo, undo } from "@codemirror/commands";
import { Compartment, EditorSelection, EditorState, type Transaction } from "@codemirror/state";
import type { EditorView, KeyBinding } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { expect, it } from "vitest";
import {
  type CellPosition,
  type CellRange,
  canPoint,
  excel,
  getFormulaMode,
  googleSheets,
  pointAt,
  pointingKeymap,
  type PointerSpan,
  type PointingConfig,
  spreadsheet,
  type SpreadsheetConfig,
} from "../src/index";
import { spreadsheetConfig } from "../src/config";
import { referenceAt } from "../src/pointing/reference-at";
import { pointedText } from "../src/pointing/reference-text";
import { pointedReference, setTouched } from "../src/pointing/state";
import { formulaTree } from "../src/tree";
import { functions } from "./functions";
import { stubView } from "./stub-view";

// Rules that hold after every step of any sequence of user and host actions, in every configuration.
// FUZZ_RUNS sets how many sequences run; FUZZ_SEED runs one seed.

type Action =
  | { do: "key"; key: string; shift?: true }
  | { do: "type"; text: string }
  | { do: "backspace" }
  | { do: "caret"; anchor: number; head: number; by: "select" | "select.pointer" | "tap" }
  | {
      do: "pointAt";
      cell: CellPosition | CellRange;
      extend?: true;
      add?: true;
      sheet?: string | null;
      sheetTo?: string | null;
      span?: PointerSpan;
    }
  | { do: "host"; text: string; at: number; all?: true }
  | { do: "undo" }
  | { do: "redo" }
  | { do: "readOnly"; on: boolean };

interface Case {
  seed: number;
  config: string;
  doc: string;
  caret: number;
  actions: Action[];
}

const workbook: SpreadsheetConfig = { functions, sheets: ["Sheet1", "Q1 Sales"], sheet: "Sheet1", origin: { row: 5, column: 5 } };
const configs: Record<string, { config: SpreadsheetConfig; pointing?: PointingConfig; keepsEntry?: boolean }> = {
  excel: { config: excel },
  "excel, host keeps entry": { config: excel, keepsEntry: true },
  "excel, keepAbsolute, repointOnToggle": { config: { ...excel, keepAbsolute: true, repointOnToggle: true } },
  googleSheets: { config: googleSheets },
  "googleSheets, host keeps entry": { config: googleSheets, keepsEntry: true },
  "googleSheets, no keepAbsolute, repointOnToggle or pointAfterEdit": {
    config: { ...googleSheets, keepAbsolute: false, repointOnToggle: false, pointAfterEdit: false },
  },
  default: { config: {} },
  "default, ready mode, 30x12 grid": { config: {}, pointing: { mode: "ready", rows: 30, columns: 12 } },
};

const docs = [
  "",
  "=",
  "=SUM(",
  "=A1+",
  "=sum(a1,sheet1!b2",
  "=IF(A1>,",
  "=SUM(A1.:.B2",
  "={1,",
  "=Sheet1!A1:B2+'Q1 Sales'!$C$3",
  "=SUM(A1:B2,C3)",
];
const chunks = [
  "=",
  "SUM(",
  "(",
  "A1",
  ":",
  ",",
  "+",
  ")",
  "1",
  '"x"',
  " ",
  "$",
  ".:.",
  "{",
  "}",
  "Sheet1!",
  "'Q1 Sales'!",
  "b2",
  "sheet1!",
];
const keys: [key: string, shifts: boolean][] = [
  ...["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].flatMap((key): [string, boolean][] => [
    [key, true],
    [`Mod-${key}`, true],
  ]),
  ["Home", true],
  ["Ctrl-Home", true],
  ["F2", false],
  ["F4", false],
  ["Ctrl-Space", false],
  ["Shift-Space", false],
  ["Ctrl-PageDown", true],
  ["Ctrl-PageUp", true],
  ["Alt-ArrowDown", true],
  ["Alt-ArrowUp", true],
  ["Enter", true],
  ["Tab", true],
  ["Escape", false],
  ["Ctrl-Enter", true],
  ["Alt-Enter", false],
];
const sheets = [undefined, null, "Sheet1", "Q1 Sales", "q1 sales"];

function random(seed: number) {
  let s = seed;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  const pick = <T>(items: readonly T[]): T => items[int(items.length)]!;
  const fraction = () => Math.round(next() * 100) / 100;
  return { next, int, pick, fraction, chance: (p: number) => next() < p };
}

function randomAction(r: ReturnType<typeof random>): Action {
  const roll = r.next();
  if (roll < 0.45) {
    const [key, shifts] = r.pick(keys);
    return shifts && r.chance(0.35) ? { do: "key", key, shift: true } : { do: "key", key };
  }
  if (roll < 0.65) return { do: "type", text: r.pick(chunks) };
  if (roll < 0.69) return { do: "backspace" };
  if (roll < 0.77) {
    const anchor = r.fraction();
    return { do: "caret", anchor, head: r.chance(0.8) ? anchor : r.fraction(), by: r.pick(["select", "select.pointer", "tap"] as const) };
  }
  if (roll < 0.88) {
    const cell = r.chance(0.6)
      ? { row: r.int(12), column: r.int(12) }
      : { startRow: r.int(12), startColumn: r.int(12), endRow: r.int(12), endColumn: r.int(12) };
    const action: Action = { do: "pointAt", cell };
    if (r.chance(0.3)) action.extend = true;
    if (r.chance(0.15)) action.add = true;
    const sheet = r.pick(sheets);
    if (sheet !== undefined) action.sheet = sheet;
    if (r.chance(0.1)) action.sheetTo = r.pick(["Q1 Sales", "Sheet1", null]);
    if (r.chance(0.15)) action.span = r.pick(["cells", "columns", "rows"] as const);
    return action;
  }
  if (roll < 0.91)
    return r.chance(0.3) ? { do: "host", text: r.pick(docs), at: 0, all: true } : { do: "host", text: r.pick(chunks), at: r.fraction() };
  if (roll < 0.96) return { do: "undo" };
  if (roll < 0.98) return { do: "redo" };
  return { do: "readOnly", on: r.chance(0.7) };
}

function generate(seed: number): Case {
  const r = random(seed);
  const doc = r.pick(docs);
  const actions = Array.from({ length: 1 + r.int(12) }, () => randomAction(r));
  return { seed, config: r.pick(Object.keys(configs)), doc, caret: r.int(doc.length + 1), actions };
}

const label = (a: Action): string => {
  switch (a.do) {
    case "key":
      return `${a.shift ? "Shift+" : ""}${a.key}`;
    case "type":
      return `type ${JSON.stringify(a.text)}`;
    case "caret":
      return `${a.by} ${a.anchor}${a.head === a.anchor ? "" : `-${a.head}`}`;
    case "pointAt": {
      const { do: _, cell, ...options } = a;
      return `pointAt ${JSON.stringify(cell)}${Object.keys(options).length ? ` ${JSON.stringify(options)}` : ""}`;
    }
    case "host":
      return a.all ? `host sets ${JSON.stringify(a.text)}` : `host inserts ${JSON.stringify(a.text)} at ${a.at}`;
    case "readOnly":
      return `readOnly ${a.on}`;
    default:
      return a.do;
  }
};

const readOnly = new Compartment();

function press(view: EditorView, bindings: readonly KeyBinding[], key: string, shift: boolean): boolean {
  for (const binding of bindings) if (binding.key === key && (shift ? binding.shift : binding.run)?.(view)) return true;
  // A key the formula keymap leaves alone moves the caret, roughly as CodeMirror's default keymap does.
  const { state } = view;
  const caret = state.selection.main;
  const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };
  const edge: Record<string, number> = { ArrowUp: 0, Home: 0, "Ctrl-Home": 0, "Mod-ArrowLeft": 0, "Mod-ArrowUp": 0 };
  const head =
    key in step
      ? !shift && !caret.empty
        ? step[key]! < 0
          ? caret.from
          : caret.to
        : caret.head + step[key]!
      : key in edge
        ? 0
        : ["ArrowDown", "Mod-ArrowRight", "Mod-ArrowDown"].includes(key)
          ? state.doc.length
          : null;
  if (head === null) return false;
  const to = Math.max(0, Math.min(state.doc.length, head));
  view.dispatch({ selection: EditorSelection.range(shift ? caret.anchor : to, to), userEvent: "select" });
  return false;
}

function perform(view: EditorView, action: Action, bindings: readonly KeyBinding[]): boolean {
  const { state } = view;
  const at = (fraction: number) => Math.round(fraction * state.doc.length);
  switch (action.do) {
    case "key":
      return press(view, bindings, action.key, !!action.shift);
    case "type":
      // The browser types nothing into a read-only editor.
      if (state.readOnly) return false;
      view.dispatch(state.replaceSelection(action.text), { userEvent: "input.type" });
      return true;
    case "backspace": {
      const { from, to, empty } = state.selection.main;
      if (state.readOnly || (empty && from === 0)) return false;
      view.dispatch({ changes: { from: empty ? from - 1 : from, to }, userEvent: "delete.backward" });
      return true;
    }
    case "caret":
      if (action.by === "tap") view.dispatch({ effects: setTouched.of(true) });
      view.dispatch({
        selection: EditorSelection.range(at(action.anchor), at(action.head)),
        userEvent: action.by === "tap" ? "select" : action.by,
      });
      return true;
    case "pointAt": {
      const { do: _, cell, ...options } = action;
      return pointAt(view, cell, options);
    }
    case "host":
      // A host that replaces the text puts the caret at its end; CodeMirror maps a selection inside the replaced text to a reversed range.
      view.dispatch(
        action.all
          ? { changes: { from: 0, to: state.doc.length, insert: action.text }, selection: { anchor: action.text.length } }
          : { changes: { from: at(action.at), insert: action.text } },
      );
      return true;
    case "undo":
      return undo(view);
    case "redo":
      return redo(view);
    case "readOnly":
      view.dispatch({ effects: readOnly.reconfigure(EditorState.readOnly.of(action.on)) });
      return true;
  }
}

const errorCount = (state: EditorState) => {
  let errors = 0;
  formulaTree(state).iterate({ enter: (node) => void (node.type.isError && errors++) });
  return errors;
};

// Errors in the text up to pos: what is typed after the caret can be anything, and a reference before it changes how it recovers.
const errorsUpTo = (state: EditorState, pos: number) => errorCount(state.update({ changes: { from: pos, to: state.doc.length } }).state);

// Excel points inside an array constant too, and refuses the reference when the entry commits.
function refusedOnCommit(state: EditorState, pos: number): boolean {
  if (state.facet(spreadsheetConfig).dialect.arrayExpressions) return false;
  for (let node: SyntaxNode | null = formulaTree(state).resolveInner(pos, -1); node; node = node.parent)
    if (node.name === "ArrayConstant") return true;
  return false;
}

const unsigned = (text: string) => text.replace(/\$/g, "").toUpperCase();

function show(state: EditorState): string {
  const text = state.doc.toString();
  const { from, to } = state.selection.main;
  const marked =
    from === to ? `${text.slice(0, from)}|${text.slice(from)}` : `${text.slice(0, from)}[${text.slice(from, to)}]${text.slice(to)}`;
  return `${JSON.stringify(marked)} ${getFormulaMode(state)}${state.readOnly ? " read-only" : ""}`;
}

// A broken rule reads "rule — detail"; only the rule names its class.
const ruleOf = (broken: string) => broken.split(" — ")[0]!;
const within = (broken: string | null, where: string, state: EditorState) => broken && `${broken} — ${where}: ${show(state)}`;

function stateRule(state: EditorState): string | null {
  const mode = getFormulaMode(state);
  const pointed = pointedReference(state);
  if (mode === null) return "the mode is never null with pointing on";
  if ((mode === "point") !== !!pointed) return "the mode is point exactly when there is a pointer";
  if (!pointed) return null;
  const caret = state.selection.main;
  if (!caret.empty || caret.head !== pointed.to) return "the caret is at the pointer's end";
  const written = pointedText(state, pointed);
  if (written.toUpperCase() !== state.sliceDoc(pointed.from, pointed.to).toUpperCase())
    return `the pointer stands on the text it writes, in any case — it writes ${written}`;
  const node = referenceAt(state, pointed.to);
  if (refusedOnCommit(state, pointed.from)) return null;
  if (!node || node.to !== pointed.to || node.from > pointed.from)
    return "the pointer's text reads back as a reference ending where it ends";
  return null;
}

interface Step {
  action: Action;
  before: EditorState;
  after: EditorState;
  transactions: readonly Transaction[];
  calls: readonly string[];
  returned: boolean;
}

function stepRule({ action, before, after, transactions, calls, returned }: Step): string | null {
  const changed = before.doc.toString() !== after.doc.toString();
  const isKey = (...names: string[]) => action.do === "key" && names.includes(action.key);
  if (before.readOnly && action.do !== "host" && action.do !== "readOnly" && (changed || calls.length))
    return "read-only: nothing changes the text or calls the host";
  for (const tr of transactions) {
    if (!tr.isUserEvent("input.type.point") || !tr.docChanged) continue;
    let [from, toA, toB] = [0, 0, 0];
    tr.changes.iterChangedRanges((fromA, endA, _fromB, endB) => void ([from, toA, toB] = [fromA, endA, endB]));
    if (errorsUpTo(tr.state, toB) > errorsUpTo(tr.startState, toA) && !refusedOnCommit(tr.startState, from))
      return `pointing adds no parse error to the text up to the reference — ${show(tr.startState)} → ${show(tr.state)}`;
  }
  if (isKey("F4") && unsigned(before.doc.toString()) !== unsigned(after.doc.toString())) return "F4 changes only $ signs and letter case";
  if (action.do === "pointAt" && returned !== canPoint(before, { add: action.add })) return "pointAt returns what canPoint said";
  if (action.do === "pointAt" && !returned && changed) return "a refused pointAt leaves the text alone";
  if (action.do === "key" && getFormulaMode(before) === "ready" && changed) return "keys in ready mode leave the text alone";
  if (isKey("Enter", "Tab", "Escape") && changed) return "Enter, Tab and Escape leave the text alone";
  if (calls.some((call) => call.endsWith(":true")) && getFormulaMode(after) !== "ready")
    return "a stored or thrown-away entry is in ready mode";
  return null;
}

// Checked on a copy, so the sequence itself goes on unchanged.
function historyRule(state: EditorState, startDoc: string): string | null {
  const writable = () => stubView(state.update({ effects: readOnly.reconfigure([]) }).state);
  const view = writable();
  const doc = view.state.doc.toString();
  // CodeMirror's own history drops an undone step that changed nothing, so only a step that changes the text must come back.
  if (undo(view) && view.state.doc.toString() !== doc) {
    const undone = within(stateRule(view.state), "after undo", view.state);
    if (undone) return undone;
    redo(view);
    if (view.state.doc.toString() !== doc) return within("undo then redo gives back the text", "after undo, redo", view.state);
    const redone = within(stateRule(view.state), "after undo, redo", view.state);
    if (redone) return redone;
  }
  const all = writable();
  for (let i = 0; i < 100 && undo(all); i++) {
    const broken = within(stateRule(all.state), "while undoing everything", all.state);
    if (broken) return broken;
  }
  return all.state.doc.toString() === startDoc ? null : "undoing everything gives back the starting text";
}

interface Failure {
  rule: string;
  step: number;
  trace: string[];
}

function run({ config: name, doc, caret, actions }: Case): Failure | null {
  const { config, pointing, keepsEntry } = configs[name]!;
  const calls: string[] = [];
  const answer = (call: string) => {
    calls.push(`${call}:${!keepsEntry}`);
    return !keepsEntry;
  };
  const transactions: Transaction[] = [];
  const view = stubView(
    EditorState.create({
      doc,
      selection: { anchor: caret },
      extensions: [
        spreadsheet({
          ...workbook,
          ...config,
          pointing: { ...pointing, commit: () => answer("commit"), cancel: () => answer("cancel") },
        }),
        history(),
        readOnly.of([]),
      ],
    }),
    (tr) => transactions.push(tr),
  );
  const bindings = config.keymap ?? pointingKeymap;
  const trace = [`start ${show(view.state)}`];
  const fail = (rule: string, step: number) => ({ rule, step, trace });
  const startRule = stateRule(view.state);
  if (startRule) return fail(startRule, -1);
  for (const [step, action] of actions.entries()) {
    const before = view.state;
    transactions.length = 0;
    calls.length = 0;
    try {
      const returned = perform(view, action, bindings);
      trace.push(`${label(action)} → ${show(view.state)}${calls.length ? ` [${calls.join(", ")}]` : ""}`);
      const broken =
        stateRule(view.state) ??
        stepRule({ action, before, after: view.state, transactions, calls, returned }) ??
        historyRule(view.state, doc);
      if (broken) return fail(broken, step);
    } catch (error) {
      trace.push(`${label(action)} → throws ${(error as Error).stack?.split("\n").slice(0, 3).join(" ")}`);
      return fail("no action throws", step);
    }
  }
  return null;
}

// Drops one action at a time while the same rule still breaks.
function shrink(failing: Case, rule: string): Case {
  let smallest = failing;
  for (let shrunk = true; shrunk; ) {
    shrunk = false;
    for (let i = smallest.actions.length - 1; i >= 0; i--) {
      const fewer = { ...smallest, actions: smallest.actions.filter((_, j) => j !== i) };
      const failure = run(fewer);
      if (failure && ruleOf(failure.rule) === rule) {
        smallest = { ...fewer, actions: fewer.actions.slice(0, failure.step + 1) };
        shrunk = true;
      }
    }
  }
  return smallest;
}

it("no sequence of user and host actions breaks a rule", () => {
  const seeds = process.env.FUZZ_SEED
    ? [Number(process.env.FUZZ_SEED)]
    : Array.from({ length: Number(process.env.FUZZ_RUNS ?? 10000) }, (_, i) => i + 1);
  const classes = new Map<string, { failing: Case; failure: Failure }>();
  for (const seed of seeds) {
    const generated = generate(seed);
    const first = run(generated);
    if (!first) continue;
    const failing = shrink(generated, ruleOf(first.rule));
    const failure = run(failing)!;
    const last = failing.actions[failure.step];
    const key = `${ruleOf(failure.rule)}, after ${last ? (last.do === "key" ? label(last).replace("Shift+", "") : last.do) : "start"}`;
    const known = classes.get(key);
    if (!known || failing.actions.length < known.failing.actions.length) classes.set(key, { failing, failure });
  }
  const report = [...classes].map(
    ([key, { failing, failure }]) =>
      `${key}\n  seed ${failing.seed}, ${failing.config}\n  ${failure.trace.join("\n  ")}\n  ${failure.rule}\n  ${JSON.stringify(failing)}`,
  );
  expect(report.join("\n\n")).toBe("");
}, 120_000);
