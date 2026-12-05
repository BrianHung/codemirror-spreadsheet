import { type Completion, CompletionContext, type CompletionResult, insertCompletionText } from "@codemirror/autocomplete";
import { type ChangeSet, EditorState } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { parserFor } from "lezer-spreadsheet";
import { describe, expect, it, vi } from "vitest";
import {
  canPoint,
  closedFormula,
  cycleAbsolute,
  commaDecimalDialect,
  excel,
  excelDialect,
  getArgumentHint,
  getReferences,
  googleSheets,
  googleSheetsDialect,
  isFormula,
  localizeDialect,
  moveReference,
  parseReference,
  pointAt,
  spreadsheet,
  type SpreadsheetConfig,
  translateFormula,
} from "../src/index";
import { parseSheetPrefix } from "../src/sheet-name";
import { formulaTree as tree } from "../src/tree";
import { functions } from "./functions";
import { stubView } from "./stub-view";

// Each rule sweeps the whole corpus, so it is slow on a busy machine.
vi.setConfig({ testTimeout: 300_000 });

// Rules every editor feature keeps on every prefix of real and hand-written formulas, and at every caret position in them.

const lezerTests = new URL("../../lezer-spreadsheet/test/", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, lezerTests));
const formulaLines = (file: string) =>
  read(file)
    .toString("utf8")
    .split("\n")
    .filter((line) => /^\{?=/.test(line));
const sample = (file: string, count: number) => {
  const all = gunzipSync(read(file)).toString("utf8").split("\n").filter(Boolean);
  return Array.from({ length: count }, (_, i) => `=${all[Math.floor((i * all.length) / count)]}`);
};

const written = ["constants.txt", "functions.txt", "operators.txt", "references.txt", "recovery.txt"].flatMap(formulaLines);
const parity = read("corpus/parity.txt")
  .toString("utf8")
  .split("\n")
  .filter((line) => /^[+-] [+-] /.test(line))
  .map((line) => line.slice(4));
const real = [...sample("corpus/enron.txt.gz", 150), ...sample("corpus/euses.txt.gz", 100)];
const spills = ["=A1#", "=SUM(Sheet1!$B$2#)*2", "='Q1 Sales'!C3#+1"];
const corpus = [...new Set([...written, ...parity, ...real, ...spills])];
// Sheet names that read as a cell, a column or an R1C1 reference in Excel, Google Sheets, or both.
const sheetNames = ["Sheet1", "Q1 Sales", "It's", "A1", "XFE1", "ZZZ1", "R1C1", "R2", "C3", "TRUE"];

const workbook: SpreadsheetConfig = {
  functions,
  names: ["TaxRate", { name: "Sales", refersTo: "Sheet1!A1:A9" }],
  sheets: sheetNames,
  tables: [{ name: "Orders", columns: ["Item", "Unit Price", "Sales"] }],
  table: "Orders",
  pointing: true,
};
const products = { excel: { ...excel, ...workbook }, googleSheets: { ...googleSheets, ...workbook } };
const r1c1 = { ...excel, ...workbook, referenceStyle: "R1C1" as const };

const wordChar = /[\p{L}\p{N}_]/u;
const stateOf = (doc: string, pos: number, config: SpreadsheetConfig) =>
  EditorState.create({ doc, selection: { anchor: pos }, extensions: spreadsheet(config) });

function applied(state: EditorState, result: CompletionResult, option: Completion): ChangeSet {
  let changes = state.changes();
  const view = stubView(state, (tr) => (changes = changes.compose(tr.changes)));
  const to = result.to ?? state.selection.main.head;
  if (typeof option.apply === "function") option.apply(view, option, result.from, to);
  else view.dispatch(insertCompletionText(state, option.apply ?? option.label, result.from, to));
  return changes;
}

// Every place a caret can be while a formula is typed: the end of each prefix, and inside the whole formula.
function* carets(formula: string): Generator<[doc: string, pos: number]> {
  for (let i = 1; i <= formula.length; i++) yield [formula.slice(0, i), i];
  for (let i = 1; i < formula.length; i++) yield [formula, i];
}

const errorCount = (state: EditorState) => {
  let errors = 0;
  tree(state).iterate({ enter: (node) => void (node.type.isError && errors++) });
  return errors;
};

describe.each(Object.entries(products))("in %s", (_, config) => {
  it("an accepted completion never glues itself to the word after it", () => {
    const glued: string[] = [];
    for (const formula of corpus)
      for (const [doc, pos] of carets(formula)) {
        const state = stateOf(doc, pos, config);
        const result = spreadsheetCompletion(state, pos);
        for (const option of result?.options.slice(0, 3) ?? []) {
          const after = applied(state, result!, option);
          const text = after.apply(state.doc).toString();
          after.iterChanges((_fromA, _toA, _fromB, toB) => {
            if (wordChar.test(text[toB - 1] ?? "") && wordChar.test(text[toB] ?? ""))
              glued.push(`${doc.slice(0, pos)}|${doc.slice(pos)} + ${option.label} → ${text}`);
          });
        }
      }
    expect(glued.slice(0, 10)).toEqual([]);
  });

  it("closing an entry is idempotent and only appends closers", () => {
    const wrong: string[] = [];
    for (const formula of corpus)
      for (let i = 1; i <= formula.length; i++) {
        const doc = formula.slice(0, i);
        const closed = closedFormula(stateOf(doc, i, config));
        const again = closedFormula(stateOf(closed, closed.length, config));
        if (!closed.startsWith(doc) || !/^[)}\]"]*$/.test(closed.slice(doc.length)) || again !== closed)
          wrong.push(`${doc} → ${closed} → ${again}`);
      }
    expect(wrong.slice(0, 10)).toEqual([]);
  });

  it("the argument hint names its call and a parameter the function has", () => {
    const wrong: string[] = [];
    for (const formula of corpus)
      for (const [doc, pos] of carets(formula)) {
        const hint = getArgumentHint(stateOf(doc, pos, config));
        if (!hint) continue;
        const count = hint.spec?.parameters?.length ?? 0;
        const named = doc.slice(hint.from, hint.from + hint.name.length) === hint.name && hint.from < pos && hint.open < pos;
        if (!named || hint.argument < 0 || hint.parameters.some((index) => index < 0 || index >= count))
          wrong.push(`${doc.slice(0, pos)}|${doc.slice(pos)} → ${JSON.stringify({ ...hint, spec: hint.spec?.name })}`);
      }
    expect(wrong.slice(0, 10)).toEqual([]);
  });

  it("nothing is offered inside a string", () => {
    const offered: string[] = [];
    for (const formula of corpus)
      for (const [doc, pos] of carets(formula)) {
        const state = stateOf(doc, pos, config);
        const node = tree(state).resolveInner(pos, -1);
        const inString = node.name === "String" && node.from < pos && (pos < node.to || !/"$/.test(state.sliceDoc(node.from + 1, node.to)));
        if (inString && (spreadsheetCompletion(state, pos) || spreadsheetCompletion(state, pos, true)))
          offered.push(`${doc.slice(0, pos)}|`);
      }
    expect(offered.slice(0, 10)).toEqual([]);
  });

  it("each reference is the text it covers, reads back as its range, and moves onto its own range unchanged", () => {
    const wrong: string[] = [];
    for (const formula of corpus) {
      const state = stateOf(formula, formula.length, config);
      for (const reference of getReferences(state)) {
        const text = state.sliceDoc(reference.from, reference.to);
        const move = reference.range && moveReference(state, reference, reference.range);
        if (reference.range && reference.kind !== "name" && !move) wrong.push(`${formula}: ${reference.text} cannot move onto itself`);
        if (move) {
          const moved = stateOf(state.update(move).state.doc.toString(), 0, config);
          const end = reference.to + moved.doc.length - formula.length;
          const again = getReferences(moved).find((other) => other.from === reference.from && other.to === end);
          const same = (r: typeof reference) => JSON.stringify([r.kind, r.sheet, r.sheetTo, r.file, r.range]);
          const outside = moved.sliceDoc(0, reference.from) + moved.sliceDoc(end);
          if (outside !== formula.slice(0, reference.from) + formula.slice(reference.to) || !again || same(again) !== same(reference))
            wrong.push(`${formula}: moving ${reference.text} onto itself gives ${moved.doc}`);
        }
        const parsed = reference.range && reference.kind !== "name" ? parseReference(reference.text) : null;
        if (text !== reference.text || (parsed && JSON.stringify(parsed.range) !== JSON.stringify(reference.range)))
          wrong.push(`${formula}: ${reference.text} ${JSON.stringify(reference.range)} vs ${JSON.stringify(parsed?.range)}`);
      }
    }
    expect(wrong.slice(0, 10)).toEqual([]);
  });

  it("F4 only adds or removes $ signs and writes references in capitals, and on a formula that parses four presses give back the text", () => {
    const wrong: string[] = [];
    const unsigned = (text: string) => text.replace(/\$/g, "").toUpperCase();
    for (const formula of corpus)
      for (let pos = 1; pos <= formula.length; pos++) {
        const state = stateOf(formula, pos, config);
        const view = stubView(state);
        const texts = [1, 2, 3, 4].map(() => {
          cycleAbsolute(view);
          return view.state.doc.toString();
        });
        const returns = errorCount(state) > 0 || texts[3]!.toUpperCase() === formula.toUpperCase();
        if (texts.some((text) => unsigned(text) !== unsigned(formula)) || !returns)
          wrong.push(`${formula.slice(0, pos)}|${formula.slice(pos)} → ${texts.join(" → ")}`);
      }
    expect(wrong.slice(0, 10)).toEqual([]);
  });

  it("pointing inserts a reference where one can go, keeps the rest, and adds no error", () => {
    const wrong: string[] = [];
    // Excel points inside an array constant too, and refuses the reference when the entry commits.
    const refusedOnCommit = (state: EditorState, pos: number) => {
      if (config.dialect?.arrayExpressions) return false;
      for (let node: SyntaxNode | null = tree(state).resolveInner(pos, -1); node; node = node.parent)
        if (node.name === "ArrayConstant") return true;
      return false;
    };
    const valid = corpus.filter((formula) => errorCount(stateOf(formula, 0, config)) === 0);
    for (const formula of valid)
      for (const [doc, pos] of carets(formula)) {
        const state = stateOf(doc, pos, config);
        if (!isFormula(state)) continue;
        for (const sheet of [null, "Q1 Sales"]) {
          const view = stubView(state);
          const pointed = pointAt(view, { row: 2, column: 1 }, { sheet });
          const text = view.state.doc.toString();
          if (pointed !== canPoint(state) || (!pointed && text !== doc)) wrong.push(`${doc.slice(0, pos)}|${doc.slice(pos)} → ${pointed}`);
          else if (pointed && !refusedOnCommit(state, pos) && errorCount(view.state) > errorCount(state))
            wrong.push(`${doc.slice(0, pos)}|${doc.slice(pos)} → ${text}`);
        }
      }
    expect(wrong.slice(0, 10)).toEqual([]);
  });
});

// A formula moves between products, so a sheet named like a reference in any of them is quoted in all.
const readsAsReference = (name: string) =>
  [excelDialect, googleSheetsDialect, { ...excelDialect, referenceStyle: "R1C1" as const }].some((dialect) => {
    const formula = parserFor(dialect).parse(`=${name}`).topNode.firstChild?.nextSibling;
    return !!formula && formula.name !== "Name" && formula.name !== "Boolean";
  });

it.each(Object.entries(products))(
  "in %s, pointing at a sheet writes the host's spelling, quoted where any product reads a reference",
  (_, config) => {
    const wrong: string[] = [];
    for (const name of sheetNames)
      for (const asked of [name, name.toLowerCase()]) {
        const view = stubView(stateOf("=", 1, config));
        pointAt(view, { row: 0, column: 0 }, { sheet: asked });
        const text = view.state.doc.toString();
        const mustQuote = readsAsReference(name) || /[ ']/.test(name);
        if (errorCount(view.state) || parseSheetPrefix(text.slice(1)).sheet !== name || text.startsWith("='") !== mustQuote)
          wrong.push(`${asked} → ${text}`);
      }
    expect(wrong).toEqual([]);
  },
);

it("translating to a comma-decimal locale and back gives the same text", () => {
  const portuguese = localizeDialect({ ...excelDialect, ...commaDecimalDialect }, { SUM: "SOMA", IF: "SE", TRUE: "VERDADEIRO" });
  const english = parserFor(excelDialect);
  const valid = corpus.filter((formula) => {
    let clean = true;
    english.parse(formula).iterate({ enter: (node) => void (node.type.isError && (clean = false)) });
    return clean;
  });
  const changed = valid.filter(
    (formula) => translateFormula(translateFormula(formula, excelDialect, portuguese), portuguese, excelDialect) !== formula,
  );
  expect(changed.slice(0, 10)).toEqual([]);
});

it("R1C1: every rule above that reads references holds", () => {
  const wrong: string[] = [];
  for (const formula of formulaLines("dialects/r1c1.txt")) {
    const state = stateOf(formula, formula.length, { ...r1c1, origin: { row: 4, column: 2 } });
    for (const reference of getReferences(state)) {
      const parsed =
        reference.range && reference.kind !== "name"
          ? parseReference(reference.text, { style: "R1C1", origin: { row: 4, column: 2 } })
          : null;
      if (parsed && JSON.stringify(parsed.range) !== JSON.stringify(reference.range)) wrong.push(`${formula}: ${reference.text}`);
    }
  }
  expect(wrong).toEqual([]);
});

function spreadsheetCompletion(state: EditorState, pos: number, explicit = false): CompletionResult | null {
  const source = state.languageDataAt<(context: CompletionContext) => CompletionResult | null>("autocomplete", pos)[0];
  return source(new CompletionContext(state, pos, explicit));
}
