import { CompletionContext, type Completion, type CompletionResult } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import {
  commaDecimalDialect,
  localizeDialect,
  excel,
  googleSheets,
  getActiveReference,
  isFormula,
  onActiveReferenceChange,
  onReferencesChange,
  functionsFromNames,
  getArgumentHint,
  closedFormula,
  getReferences,
  mirrorFormula,
  moveReference,
  type CellRange,
  parseReference,
  spreadsheet,
  type SpreadsheetConfig,
} from "../src/index";
import { leavesEnterToHost, spreadsheetCompletionSource } from "../src/complete";
import { defaultReferenceColors } from "../src/config";
import { argumentHintState, closeArgumentHintEffect, setHintFocus } from "../src/hints";
import { functions } from "./functions";
import { stubView } from "./stub-view";

function stateFor(doc: string, config: SpreadsheetConfig = {}) {
  const at = doc.indexOf("|");
  const text = at < 0 ? doc : doc.slice(0, at) + doc.slice(at + 1);
  return EditorState.create({
    doc: text,
    selection: { anchor: at < 0 ? text.length : at },
    extensions: spreadsheet({ functions, ...config }),
  });
}

function complete(doc: string, config: SpreadsheetConfig = {}, explicit = false) {
  const state = stateFor(doc, config);
  const result = spreadsheetCompletionSource(new CompletionContext(state, state.selection.main.head, explicit));
  return result as CompletionResult | null;
}

function inserted(doc: string, label: string, config: SpreadsheetConfig = {}, explicit = false) {
  const view = stubView(stateFor(doc, config));
  const { head } = view.state.selection.main;
  const result = complete(doc, config, explicit)!;
  const option = result.options.find((o) => o.label === label)!;
  (option.apply as Exclude<Completion["apply"], string | undefined>)(view, option, result.from, result.to ?? head);
  return view.state.doc.toString();
}

const labels = (result: CompletionResult | null, type?: string) =>
  (result?.options ?? []).filter((o: Completion) => !type || o.type === type).map((o) => o.label);

it("closes what an entry leaves open, as Enter does in a spreadsheet", () => {
  const closed = (doc: string) => closedFormula(stateFor(doc));
  expect(closed("=SUM(A1")).toBe("=SUM(A1)");
  expect(closed('=IF(A1,"(a",SUM(1')).toBe('=IF(A1,"(a",SUM(1))');
  expect(closed('=IF(A1,"a""')).toBe('=IF(A1,"a""")');
  expect(closed("{=SUM((A1,B1")).toBe("{=SUM((A1,B1))}");
  expect(closed("=SUM(Orders[[#This Row],[Sales")).toBe("=SUM(Orders[[#This Row],[Sales]])");
  for (const doc of ["=SUM(A1)", '="a"', "=Orders[a']b]", "tea (", "=1+", "=SUM({1,2)", "={1,2", "=SUM({1,2", "=SUM(A1,'Q1"])
    expect(closed(doc)).toBe(doc);
  expect(closed("=SUM('Q 1'!A1")).toBe("=SUM('Q 1'!A1)");
});

describe("completion", () => {
  it("offers functions for a word being typed, wherever an operand can start", () => {
    const result = complete("=SU");
    expect(result?.from).toBe(1);
    const sum = result!.options.find((o) => o.label === "SUM")!;
    expect(sum).toMatchObject({ type: "function", detail: "(value1, ...value2)" });
    expect(sum.info).toMatch(/numbers/i);
    expect(complete("=SUM(A1, MA|)")?.from).toBe(9);
    expect(complete("=1+ab")?.from).toBe(3);
    expect(inserted("=SU|M(1)", "SUM")).toBe("=SUM(1)");
    const config = { names: ["Sales"], functions: [{ name: "FIND", parameters: [{ name: "a" }, { name: "b", values: ["FALSE"] }] }] };
    for (const [doc, label, after] of [
      ["=TR|UE", "TRUE", "=TRUE"],
      ["=1+Sa|les", "Sales", "=1+Sales"],
      ["=LET(total,1,to|tal)", "total", "=LET(total,1,total)"],
      ["=FIND(1,FA|LSE)", "FALSE", "=FIND(1,FALSE)"],
      ["=#N|/A", "#N/A", "=#N/A"],
    ])
      expect(inserted(doc, label, config), doc).toBe(after);
    for (const doc of ["={su", "={1,su", "={A1:A3;su"]) expect(complete(doc)?.from, doc).toBe(doc.length - 2);
  });

  it("offers nothing in a number, where no operand can start, or without a word unless asked", () => {
    for (const doc of ["=1e", "=SUM("]) expect(complete(doc), doc).toBeNull();
    for (const doc of ["=SUM(1)", "=1%", ""]) expect(complete(doc, {}, true), doc).toBeNull();
    expect(labels(complete("=SUM(", {}, true), "function")).toContain("SUM");
  });

  it("offers the dialect's booleans, and its errors after #, but not after a reference", () => {
    expect(labels(complete("=", { functions: [] }, true), "constant")).toEqual(["TRUE", "FALSE"]);
    expect(labels(complete("=", { functions: [], dialect: { booleans: undefined } }, true), "constant")).toEqual(["TRUE", "FALSE"]);
    expect(labels(complete("=T", { functions: [{ name: "TRUE" }, { name: "TAN" }] }), "function")).toEqual(["TAN"]);
    expect(complete("=IF(A1,#RE")).toMatchObject({ from: 7 });
    expect(labels(complete("=#"))).toEqual(expect.arrayContaining(["#N/A", "#REF!"]));
    expect(labels(complete("=#", { dialect: { errors: ["#N/D"] } }))).toEqual(["#N/D", "#REF!"]);
    expect(complete("=A1#")).toBeNull();
  });

  it("offers sheets and named ranges from the host", () => {
    const config: SpreadsheetConfig = {
      sheets: () => ["Sheet1", "My Sheet"],
      names: ["TaxRate", { name: "Sales", detail: "Sheet1!A1:A10" }],
    };
    const result = complete("=", config, true);
    expect(labels(result, "namespace")).toEqual(["Sheet1", "My Sheet"]);
    expect(labels(result, "variable")).toEqual(["TaxRate", "Sales"]);
    expect(result!.options.find((o) => o.label === "Sales")!.detail).toBe("Sheet1!A1:A10");
  });

  it("offers only names after a sheet prefix, and only sheets inside an unfinished quoted sheet name", () => {
    const config = { sheets: ["My Sheet", "Other"], names: ["TaxRate"] };
    const names = complete("=Sheet1!T", config);
    expect([names?.from, labels(names)]).toEqual([8, ["TaxRate"]]);
    expect(labels(complete("=Sheet1!", config, true))).toEqual(["TaxRate"]);
    const sheets = complete("='My", config);
    expect([sheets?.from, labels(sheets)]).toEqual([2, ["My Sheet", "Other"]]);
  });

  it("accepting a sheet inserts its name and !, in quotes where it would not read as a sheet name", () => {
    const sheet = (name: string) => inserted("=", name, { sheets: [name] }, true);
    expect(sheet("Sheet1")).toBe("=Sheet1!");
    expect(sheet("My Sheet")).toBe("='My Sheet'!");
    expect(sheet("It's")).toBe("='It''s'!");
    expect(sheet("AB12")).toBe("='AB12'!");
    expect(sheet("2024")).toBe("='2024'!");
    expect(sheet("R1C1")).toBe("='R1C1'!");
    expect(sheet("C")).toBe("='C'!");
    expect(sheet("Rates")).toBe("=Rates!");
    expect(inserted("='My", "My Sheet", { sheets: ["My Sheet"] })).toBe("='My Sheet'!");
    expect(inserted("='Bob''", "Bob''s", { sheets: ["Bob's"] })).toBe("='Bob''s'!");
    expect(inserted("='[1]She", "Sheet1", { sheets: ["Sheet1"] })).toBe("='[1]Sheet1'!");
    expect(inserted("='Sheet 1:Sh", "Sheet 3", { sheets: ["Sheet 1", "Sheet 3"] })).toBe("='Sheet 1:Sheet 3'!");
    expect(inserted("=She|!A1", "Sheet1", { sheets: ["Sheet1"] })).toBe("=Sheet1!A1");
  });

  it("offers a word that reads as a cell only what it starts, so Enter on S22 does not insert SUMX2MY2", () => {
    expect(complete("=S22")).toBeNull();
    expect(complete("=1su")).toBeNull();
    expect(labels(complete("=LOG1"))).toEqual(["LOG10"]);
    expect(labels(complete("=log1"))).toEqual(["LOG10"]);
  });

  it("leaves Enter to the host on a name or reference that is already typed, or always without acceptOnEnter", () => {
    const toHost = (doc: string, completion: Completion, config?: SpreadsheetConfig) =>
      leavesEnterToHost(stateFor(doc, config), completion);
    expect(toHost("=sales", { label: "Sales" })).toBe(true);
    expect(toHost("=Sale", { label: "Sales" })).toBe(false);
    expect(toHost("=SUM", { label: "SUM", type: "function", apply: "SUM(" })).toBe(false);
    expect(toHost("=SUM(A1:A", { label: "ABS", type: "function" }, googleSheets)).toBe(true);
    expect(toHost("=SUM(R", { label: "ROW", type: "function" }, { referenceStyle: "R1C1" })).toBe(true);
    expect(toHost("=orders", { label: "Orders", type: "class", apply: "Orders[" })).toBe(true);
    expect(toHost("=Sale", { label: "Sales" }, { acceptOnEnter: false })).toBe(true);
  });

  it("ranks shorter function names higher, so SU offers SUM before SUBSTITUTE, unless the host ranks them", () => {
    const options = complete("=SU")!.options;
    const boost = (label: string) => options.find((o) => o.label === label)!.boost!;
    expect(boost("SUM")).toBeGreaterThan(boost("SUMIF"));
    expect(boost("SUMIF")).toBeGreaterThan(boost("SUBSTITUTE"));
    expect(complete("=SU", { functions: [{ name: "SUBSTITUTE", boost: 50 }] })!.options[0].boost).toBe(50);
    const days = { functions: [{ name: "NETWORKDAYS" }, { name: "DAYS360" }, { name: "COUPDAYS" }, { name: "DAYS" }, { name: "DATE" }] };
    const found = complete("=days", { ...excel, ...days })!;
    expect(labels(found)).toEqual(["DAYS", "DAYS360", "COUPDAYS", "NETWORKDAYS"]);
    expect(found.options.map((option) => found.getMatch?.(option))).toEqual([
      [0, 4],
      [0, 4],
      [4, 8],
      [7, 11],
    ]);
    expect(labels(complete("=days", days))).toEqual(["DAYS", "DAYS360"]);
    expect(labels(complete("=Sum", { functions: [{ name: "SUM" }], names: ["SumTotal"] }))).toEqual(["SUM", "SumTotal"]);
    const da = { functions: [{ name: "DAYS" }, { name: "DAY" }, { name: "DATE" }] };
    expect(labels(complete("=da", { ...excel, ...da }))).toEqual(["DATE", "DAY", "DAYS"]);
    const sheetsBoost = (label: string) => complete("=da", { ...googleSheets, ...da })!.options.find((o) => o.label === label)!.boost!;
    expect(sheetsBoost("DAY")).toBeGreaterThan(sheetsBoost("DATE"));
  });

  it("builds a list from engine function names", () => {
    const list = functionsFromNames(["sum", "SUM", "ENGINE.ONLY"], functions);
    expect(list.map((f) => f.name)).toEqual(["SUM", "ENGINE.ONLY"]);
    expect(list[0].parameters?.length).toBe(2);
    expect(list[1].parameters).toBeUndefined();
  });

  it("offers the names LET and LAMBDA define where they are in scope", () => {
    expect(labels(complete("=LET(rate,TaxRate,ra", { names: ["TaxRate"] }), "variable")).toEqual(["rate"]);
    expect(labels(complete("=LET(rate,ra", { names: ["rare"] }), "variable")).toEqual(["rare"]);
    expect(complete("=LAMBDA(x,[y", { tables: [{ name: "T", columns: ["yield"] }], table: "T" })).toBeNull();
    expect(labels(complete("=LAMBDA(x,[y],x+SUM(", {}, true), "variable")).toEqual(["x", "y"]);
  });

  it("offers a parameter's values in its argument, once each", () => {
    const sorted = { name: "sorted", values: ["TRUE", { value: "FALSE", description: "Exact match" }] };
    const config = { functions: [{ name: "FIND", parameters: [{ name: "key" }, sorted] }] };
    const empty = complete("=FIND(A1,", config)!;
    expect(empty.options.map((o) => [o.label, o.detail])).toEqual([
      ["TRUE", undefined],
      ["FALSE", "Exact match"],
    ]);
    expect(complete("=FIND(", config)).toBeNull();
    expect(labels(complete("=FIND(A1, ", config))).toEqual(["TRUE", "FALSE"]);
    expect(labels(complete("=FIND(A1,F", config)).filter((label) => label === "FALSE")).toHaveLength(1);
  });
});

describe("argument hints", () => {
  const hint = (doc: string, config?: SpreadsheetConfig) => getArgumentHint(stateFor(doc, config));

  it("finds the innermost call and the argument around the cursor, counting empty ones", () => {
    expect(hint("=ROUND(")).toMatchObject({ name: "ROUND", argument: 0, parameters: [0], from: 1, open: 6 });
    expect(hint("=ROUND(A1, ")).toMatchObject({ argument: 1, parameters: [1] });
    expect(hint("=ROUND(|A1,2)")).toMatchObject({ argument: 0 });
    expect(hint("=ROUND(A1|,2)")).toMatchObject({ argument: 0 });
    expect(hint("=ROUND(A1,|2)")).toMatchObject({ argument: 1 });
    expect(hint("=IF(,,|)")).toMatchObject({ argument: 2, parameters: [2] });
    expect(hint("=IF(A1>0, SUM(B1,|")).toMatchObject({ name: "SUM", argument: 1 });
    expect(hint("=IF(A1>0, SUM(B1,B2),|")).toMatchObject({ name: "IF", argument: 2 });
    expect(hint("=IF(A1>0, SUM(B1,B2)|")).toMatchObject({ name: "IF", argument: 1 });
    const selected = (anchor: number, head: number) =>
      getArgumentHint(EditorState.create({ doc: "=SUM(A1,B2)+1", selection: { anchor, head }, extensions: spreadsheet({ functions }) }));
    expect(selected(8, 10)).toMatchObject({ name: "SUM", argument: 1 });
    expect(selected(8, 13)).toBeNull();
    expect(hint("=_xlfn._xlws.SUM(|")?.spec?.name).toBe("SUM");
  });

  it("is absent outside a call; turned off, the host still reads it and no tooltip shows", () => {
    for (const doc of ["=ROUND(A1,2)", "=ROUND|(A1,2)", "=1+2"]) expect(hint(doc), doc).toBeNull();
    const off = stateFor("=SUM(", { argumentHints: false });
    expect(getArgumentHint(off)).toMatchObject({ name: "SUM", argument: 0 });
    expect(off.field(argumentHintState).tooltip).toBeNull();
  });

  it("wraps around repeating parameters; in an open call, also names the parameter after them", () => {
    expect(hint("=SUM(1,2,3,|")).toMatchObject({ argument: 3, parameters: [1] });
    expect(hint("=SUMIFS(A:A,B:B,1,C:C,|")).toMatchObject({ argument: 4, parameters: [4] });
    expect(hint("=SUMIFS(A:A,B:B,1,C:C,2,|")).toMatchObject({ argument: 5, parameters: [3] });
    expect(hint("=SUMIFS(A:A,B:B,1,C:C,2,D:D,|")).toMatchObject({ argument: 6, parameters: [4] });
    expect(hint("=ROUND(1,2,|")).toMatchObject({ argument: 2, parameters: [] });
    expect(hint("=LAMBDA(x,y,|")).toMatchObject({ argument: 2, parameters: [0, 1] });
    expect(hint("=LAMBDA(x,y,|x+y)")).toMatchObject({ argument: 2, parameters: [1] });
    expect(hint("=LET(a,1,b,2,|a+b)")).toMatchObject({ argument: 4, parameters: [4] });
    expect(hint("=LET(a,1,b,|")).toMatchObject({ argument: 3, parameters: [3] });
    expect(hint("=LET(a,1,|")).toMatchObject({ argument: 2, parameters: [2, 4] });
  });

  it("shows one tooltip at the function name while the caret stays in the call; dismissed, it stays hidden until another call", () => {
    const tooltip = (state: EditorState) => state.field(argumentHintState).tooltip;
    let state = stateFor("=SUM(A1,");
    expect(tooltip(state)).toBeNull();
    state = state.update({ effects: setHintFocus.of(true) }).state;
    const shown = tooltip(state);
    expect(shown).toMatchObject({ pos: 1, above: true });
    const ready = stateFor("=SUM(A1,", { pointing: { mode: "ready" } }).update({ effects: setHintFocus.of(true) }).state;
    expect(tooltip(ready)).toBeNull();
    state = state.update({ changes: { from: 8, insert: "B" }, selection: { anchor: 9 } }).state;
    expect(tooltip(state)).toBe(shown);
    state = state.update({ effects: closeArgumentHintEffect.of(null) }).state;
    state = state.update({ changes: { from: 9, insert: "1" }, selection: { anchor: 10 } }).state;
    expect(tooltip(state)).toBeNull();
    state = state.update({ changes: { from: 10, insert: ",MAX(" }, selection: { anchor: 15 } }).state;
    expect(getArgumentHint(state)?.name).toBe("MAX");
    expect(tooltip(state)).not.toBeNull();
    expect(tooltip(state.update({ effects: setHintFocus.of(false) }).state)).toBeNull();
  });
});

describe("references", () => {
  const refs = (doc: string, config?: SpreadsheetConfig) => getReferences(stateFor(doc, config));

  it("gives references to the same cells one color, however they are written", () => {
    expect(refs("=A1+$A$1+a1+B1").map((r) => r.colorIndex)).toEqual([0, 0, 0, 1]);
    expect(refs("=A1:B2+$B$2:a1+Sheet1!A1+'Sheet1'!A1").map((r) => r.colorIndex)).toEqual([0, 0, 1, 1]);
    expect(refs("=A1+sheet1!A1+OTHER!A1", { sheet: "Sheet1", sheets: ["Sheet1", "Other"] }).map((r) => [r.sheet, r.colorIndex])).toEqual([
      ["Sheet1", 0],
      ["Sheet1", 0],
      ["Other", 1],
    ]);
  });

  it("follows the host to another sheet, though the text stays the same", () => {
    let sheet = "Sheet1";
    const state = stateFor("=A1", { sheet: () => sheet });
    sheet = "Prices";
    const moved = state.update({ changes: { from: 0, to: 3, insert: "=A1" } }).state;
    expect(getReferences(moved)[0]).toMatchObject({ sheet: "Prices" });
  });

  it("reads as a preset does, with a locale on top: in Excel an open range is a cell and a name", () => {
    const texts = (doc: string, config: SpreadsheetConfig) =>
      getReferences(EditorState.create({ doc, extensions: spreadsheet(config) })).map((r) => r.text);
    expect(texts("=SUM(A2:A)", excel)).toEqual(["A2"]);
    expect(texts("=SUM(A2:A)", {})).toEqual(["A2:A"]);
    expect(texts("=SUM(A2:A;1,5)", { ...excel, dialect: { ...excel.dialect, ...commaDecimalDialect } })).toEqual(["A2"]);
  });

  it("moveReference rewrites the cells and keeps the sheet and the $ signs", () => {
    const moved = (doc: string, range: CellRange) => {
      const state = EditorState.create({ doc, extensions: spreadsheet({ names: ["Tax"] }) });
      const spec = moveReference(state, getReferences(state)[0]!, range);
      return spec && state.update(spec).state.doc.toString();
    };
    expect(moved("=SUM(Sheet1!$A$1:B2)+1", { startRow: 1, startColumn: 1, endRow: 3, endColumn: 3 })).toBe("=SUM(Sheet1!$B$2:D4)+1");
    expect(moved("=A1:B2", { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 })).toBe("=A1");
    expect(moved("=$A:B", { startRow: 0, startColumn: 2, endRow: Infinity, endColumn: 3 })).toBe("=$C:D");
    expect(moved("=A1", { startRow: 0, startColumn: 0, endRow: 1, endColumn: 1 })).toBe("=A1:B2");
    expect(moved("=A1.:.B2", { startRow: 1, startColumn: 1, endRow: 2, endColumn: 2 })).toBe("=B2.:.C3");
    expect(moved("=$B2:A$1", { startRow: 2, startColumn: 1, endRow: 4, endColumn: 3 })).toBe("=B$3:$D5");
    expect(moved("=A:A2", { startRow: 2, startColumn: 1, endRow: Infinity, endColumn: 3 })).toBe("=B3:D");
    expect(moved("=A2:A", { startRow: Infinity, startColumn: 1, endRow: Infinity, endColumn: 1 })).toBeNull();
    expect(moved("=A1:B2", { startRow: 0, startColumn: 0, endRow: Infinity, endColumn: 1 })).toBeNull();
    expect(moved("=A2:A", { startRow: 1, startColumn: 0, endRow: 4, endColumn: 0 })).toBeNull();
    expect(moved("=Tax", { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 })).toBeNull();
    expect(moved("=A1:B2", { startRow: 3, startColumn: 3, endRow: 1, endColumn: 1 })).toBe("=B2:D4");
    expect(moved("=A2:A", { startRow: 2, startColumn: 1, endRow: Infinity, endColumn: 1 })).toBe("=B3:B");
    expect(moved("=A1", { startRow: -1, startColumn: 0, endRow: 0, endColumn: 0 })).toBeNull();
    expect(moved("=A1", { startRow: 0, startColumn: 0, endRow: 0, endColumn: 16384 })).toBeNull();
  });

  it("one reference: a sheet-qualified range, whole columns and rows; a computed range is its corners", () => {
    const [ref, ...rest] = refs("=SUM('My Sheet'!$A$1:B2)");
    expect(rest).toEqual([]);
    expect(ref).toMatchObject({ text: "'My Sheet'!$A$1:B2", sheet: "My Sheet", kind: "range" });
    const [cols, rows] = refs("=SUM(B:C)+SUM(2:3)");
    expect(cols).toMatchObject({ kind: "columns", range: { startRow: 0, startColumn: 1, endRow: Infinity, endColumn: 2 } });
    expect(rows).toMatchObject({ kind: "rows", range: { startRow: 1, startColumn: 0, endRow: 2, endColumn: Infinity } });
    expect(refs("=SUM(A1:OFFSET(B2,1,0))").map((r) => r.text)).toEqual(["A1", "B2"]);
  });

  it("colors names the host knows, even one that looks like a cell off the sheet, and structured references", () => {
    expect(refs("=A0", { names: ["A0"] }).map((r) => [r.text, r.kind])).toEqual([["A0", "name"]]);
    expect(refs("=TaxRate*Other").map((r) => r.text)).toEqual([]);
    expect(refs("=TaxRate*Other", { names: ["taxrate"] })).toMatchObject([{ text: "TaxRate", kind: "name", range: null }]);
    expect(refs("=Sheet1!Sales")).toMatchObject([{ kind: "name", sheet: "Sheet1" }]);
    const rate = { range: { startRow: 0, startColumn: 7, endRow: 0, endColumn: 7 }, sheet: "Sheet1" };
    const names = [{ name: "TaxRate", refersTo: "=Sheet1!$H$1" }];
    expect(refs("=TaxRate+Sheet1!TaxRate", { names })).toMatchObject([
      { kind: "name", ...rate },
      { kind: "name", ...rate },
    ]);
    const shadowed = refs("=LET(TaxRate,2,TaxRate)+LAMBDA(TaxRate,TaxRate*2)(1)+TaxRate", { names });
    expect(shadowed.map((r) => r.from)).toEqual([53]);
    expect(refs("=SUM(Sheet1:Sheet3!A1)")).toMatchObject([{ sheet: "Sheet1", sheetTo: "Sheet3" }]);
    expect(refs("='[1]Sheet 1:Sheet 3'!A1")).toMatchObject([{ file: "1", sheet: "Sheet 1", sheetTo: "Sheet 3" }]);
    expect(refs("=SUM(Table1[Amount])")).toMatchObject([{ text: "Table1[Amount]", kind: "structured" }]);
  });

  it("cycles through the configured colors, and can be turned off", () => {
    const list = refs("=A1+B1+C1", { referenceColors: ["red", "blue"] });
    expect(list.map((r) => r.color)).toEqual(["red", "blue", "red"]);
    const off = stateFor("=A1", { referenceColors: false });
    expect(getReferences(off).map((r) => r.color)).toEqual(defaultReferenceColors.slice(0, 1));
    expect(off.facet(EditorView.decorations).every((set) => typeof set === "function" || !set.size)).toBe(true);
    expect(
      stateFor("=A1")
        .facet(EditorView.decorations)
        .some((set) => typeof set !== "function" && set.size),
    ).toBe(true);
  });

  it("parseReference reads cells, ranges, open ranges, sheets and files, and nothing from a name", () => {
    expect(parseReference("$B$2")).toMatchObject({ kind: "cell", sheet: null, range: { startRow: 1, startColumn: 1 } });
    expect(parseReference("B2:A1")?.range).toEqual({ startRow: 0, startColumn: 0, endRow: 1, endColumn: 1 });
    expect(parseReference("A1.:.B2")?.range).toEqual({ startRow: 0, startColumn: 0, endRow: 1, endColumn: 1 });
    expect(parseReference("B2:D")).toMatchObject({ kind: "range", range: { startRow: 1, startColumn: 1, endRow: Infinity, endColumn: 3 } });
    expect(parseReference("B2:5")?.range).toEqual({ startRow: 1, startColumn: 1, endRow: 4, endColumn: Infinity });
    expect(parseReference("A:5")).toBeNull();
    expect(parseReference("'It''s'!AA10")).toMatchObject({ sheet: "It's", range: { startRow: 9, startColumn: 26 } });
    expect(parseReference("[1]Sheet1!A1")).toMatchObject({ file: "1", sheet: "Sheet1" });
    expect(parseReference("'[Book.xlsx]My Sheet'!A1")).toMatchObject({ file: "Book.xlsx", sheet: "My Sheet" });
    expect(parseReference("Sheet1!A1:Sheet1!B2")).toMatchObject({ kind: "range", sheet: "Sheet1" });
    expect(parseReference("Sheet1:Sheet3!A1")).toMatchObject({ kind: "cell", sheet: "Sheet1", sheetTo: "Sheet3" });
    expect(parseReference("'C:\\dir\\[Book.xlsx]Sheet1'!A1")).toMatchObject({ sheet: "Sheet1", file: "C:\\dir\\Book.xlsx" });
    expect(parseReference("!A1")).toBeNull();
    expect(parseReference("TaxRate")).toBeNull();
    expect(parseReference("A")).toBeNull();
    expect(parseReference("C2", { style: "R1C1" })?.kind).toBe("columns");
  });

  it("the active reference is the one the caret is in or against", () => {
    const at = (anchor: number, head = anchor) =>
      getActiveReference(EditorState.create({ doc: "=SUM(A1:B2)+C3", selection: { anchor, head }, extensions: spreadsheet() }))?.text ??
      null;
    expect(at(5)).toBe("A1:B2");
    expect(at(8)).toBe("A1:B2");
    expect(at(10)).toBe("A1:B2");
    expect(at(11)).toBeNull();
    expect(at(14)).toBe("C3");
    expect(at(2)).toBeNull();
    expect(at(5, 8)).toBeNull();
  });

  it("tells the host when the references change and when the caret enters or leaves one, and not otherwise", () => {
    const references: string[][] = [];
    const active: (string | null)[] = [];
    const listeners = [
      onReferencesChange((list) => references.push(list.map((r) => r.text))),
      onActiveReferenceChange((reference) => active.push(reference?.text ?? null)),
    ];
    const view = stubView(EditorState.create({ doc: "=A1+", extensions: [spreadsheet(), listeners] }));
    view.dispatch({ selection: { anchor: 2 } });
    view.dispatch({ selection: { anchor: 3 } });
    view.dispatch({ selection: { anchor: 4 } });
    view.dispatch({ changes: { from: 4, insert: "B2" } });
    view.dispatch({ changes: { from: 1, insert: "1+" } });
    expect(references).toEqual([
      ["A1", "B2"],
      ["A1", "B2"],
    ]);
    expect(active).toEqual(["A1", null, "B2"]);
    let origin = { row: 0, column: 0 };
    const relative = EditorState.create({ doc: "=R[1]C", extensions: spreadsheet({ referenceStyle: "R1C1", origin: () => origin }) });
    origin = { row: 4, column: 0 };
    expect(getReferences(relative.update({ selection: { anchor: 1 } }).state)).toBe(getReferences(relative));
    expect(getReferences(relative.update({}).state)[0].range).toMatchObject({ startRow: 5 });
  });
});

it("a mirrored editor that has fallen out of step takes the whole formula", () => {
  const cell = stubView(EditorState.create({ doc: "=A1", extensions: spreadsheet() }));
  const bar = stubView(EditorState.create({ doc: "=A1+B2", extensions: [spreadsheet(), mirrorFormula(() => cell)] }));
  bar.dispatch({ selection: { anchor: 6 } });
  expect(cell.state.doc.toString()).toBe("=A1+B2");
  bar.dispatch({ changes: { from: 6, insert: "+1" } });
  expect(cell.state.doc.toString()).toBe("=A1+B2+1");
});

describe("formula or text", () => {
  const count = (doc: string, config: SpreadsheetConfig = {}) => labels(complete(doc, config)).length;

  it("by default only text that starts like a formula is one", () => {
    for (const doc of ["Su", "Tea", "A1", "12/3", "SUM(A1", " =Su"]) {
      const state = EditorState.create({ doc, extensions: spreadsheet({ names: ["Tea"] }) });
      expect(isFormula(state), doc).toBe(false);
      expect(count(doc), doc).toBe(0);
    }
    for (const doc of ["=Su", "+Su", "-Su", "@Su"]) expect(count(doc), doc).toBeGreaterThan(0);
    expect(isFormula(EditorState.create({ doc: "Tea", extensions: spreadsheet(excel) }))).toBe(false);
  });
});

it("R1C1 references are read as ranges, whole columns and rows, behind a sheet prefix, and follow the origin", () => {
  let origin = { row: 4, column: 2 };
  const refs = (doc: string) =>
    getReferences(EditorState.create({ doc, extensions: spreadsheet({ referenceStyle: "R1C1", origin }) })).map((r) => [
      r.text,
      r.kind,
      r.range,
    ]);
  expect(refs("=SUM(R1C1:R[1]C3)")[0]).toEqual(["R1C1:R[1]C3", "range", { startRow: 0, startColumn: 0, endRow: 5, endColumn: 2 }]);
  expect(refs("=SUM(C2:C3)+SUM(R[-1])+Prices!R2C2").map((r) => [r[0], r[1]])).toEqual([
    ["C2:C3", "columns"],
    ["R[-1]", "rows"],
    ["Prices!R2C2", "cell"],
  ]);
  let state = EditorState.create({ doc: "=R[-1]C", extensions: spreadsheet({ referenceStyle: "R1C1", origin: () => origin }) });
  expect(getReferences(state)[0]!.range).toMatchObject({ startRow: 3, startColumn: 2 });
  origin = { row: 9, column: 0 };
  state = state.update({}).state;
  expect(getReferences(state)[0]!.range).toMatchObject({ startRow: 8, startColumn: 0 });
});

describe("tables", () => {
  const tables = [{ name: "Orders", columns: ["Item", "Sales", "Units"] }];
  const offered = (doc: string) => {
    const result = complete(doc, { tables });
    return result && { from: result.from, labels: labels(result) };
  };

  it("completes the table name, then its columns and # items inside the brackets", () => {
    expect(offered("=SUM(Ord")!.labels).toContain("Orders");
    expect(offered("=SUM(Orders[")).toEqual({
      from: 12,
      labels: ["Item", "Sales", "Units", "#All", "#Data", "#Headers", "#Totals", "#This Row"],
    });
    expect(offered("=SUM(Orders[[#Headers],[Sa")!.from).toBe(24);
    expect(offered("=SUM(Nope[")!.labels).toEqual(["#All", "#Data", "#Headers", "#Totals", "#This Row"]);
  });

  it("writes a column the way its place in the brackets needs", () => {
    const config = { tables: [{ name: "T", columns: ["Item", "Net Sales", "Tax #1", "It's"] }] };
    const column = (doc: string, label: string) => inserted(doc, label, config);
    expect(column("=T[", "Net Sales")).toBe("=T[Net Sales]");
    expect(column("=T[", "Tax #1")).toBe("=T[[Tax '#1]]");
    expect(column("=T[It", "It's")).toBe("=T[[It''s]]");
    expect(column("=T[@It", "Item")).toBe("=T[@Item]");
    expect(column("=T[Net| Sales]", "Net Sales")).toBe("=T[Net Sales]");
    expect(column("=T[@", "Net Sales")).toBe("=T[@[Net Sales]]");
    expect(column("=T[[#Headers],", "Item")).toBe("=T[[#Headers],[Item]");
    expect(column("=T[[Item]:[", "Net Sales")).toBe("=T[[Item]:[Net Sales]");
    expect(complete("=T[Item]", config)).toBeNull();
  });

  it("completes the columns of the table the cell is in without its name", () => {
    expect(offered("=[@")).toBeNull();
    expect(complete("=[@Sa", { tables, table: "Orders" })).toMatchObject({
      from: 3,
      options: expect.arrayContaining([expect.objectContaining({ label: "Sales" })]),
    });
    expect(labels(complete("=[@", { tables, table: (state) => (state.doc.length ? "Orders" : undefined) }))).toContain("Sales");
    expect(labels(complete("=T", { names: (state) => [`Tax${state.doc.length}`] }), "variable")).toEqual(["Tax2"]);
  });
});

describe("locales", () => {
  it("a localized dialect translates the function list", () => {
    const config: SpreadsheetConfig = {
      dialect: localizeDialect(commaDecimalDialect, { SUM: "SOMA", IF: "SE", TRUE: "VERDADEIRO", FALSE: "FALSO" }),
      functions,
    };
    const state = stateFor("=SOMA(1,5;", config);
    expect(getArgumentHint(state)?.name).toBe("SOMA");
    expect(getArgumentHint(state)!.spec!.description).toBe(functions.find((f) => f.name === "SUM")!.description);
    const offered = labels(complete("=SO", config));
    expect(offered).toContain("SOMA");
    expect(offered).not.toContain("SUM");
    expect(labels(complete("=VE", config))).toContain("VERDADEIRO");
    expect(labels(complete("=VLOOKUP(1;2;3;", config), "enum")).toEqual(["VERDADEIRO", "FALSO"]);
  });
});

it("user defined functions are told apart from the engine's, given a function list", () => {
  const callee = (doc: string, config: SpreadsheetConfig = {}) => syntaxTree(stateFor(doc, config)).resolveInner(2, -1).name;
  const mine = { name: "MYFN", userDefined: true, parameters: [{ name: "x" }] };
  expect(callee("=SUM(1)")).toBe("Function");
  expect(callee("=MYFN(1)", { functions: [...functions, mine] })).toBe("UserFunction");
  expect(callee("=SUMM(1)")).toBe("UserFunction");
  expect(callee("=ANYTHING(1)", { functions: [] })).toBe("Function");
  expect(getArgumentHint(stateFor("=MYFN(|", { functions: [...functions, mine] }))?.spec?.name).toBe("MYFN");
});
