import { CompletionContext, completionKeymap } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import { history, undo } from "@codemirror/commands";
import { EditorState, type Extension, Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { keymap } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import {
  canPoint,
  commaDecimalDialect,
  cycleAbsolute,
  excelDialect,
  getActiveReference,
  getFormulaMode,
  getPointer,
  googleSheetsDialect,
  type Dialect,
  mirrorFormula,
  FormulaMode,
  onFormulaModeChange,
  onPointerChange,
  pointAt,
  pointingKeymap,
  setFormulaMode,
  excel,
  googleSheets,
  spreadsheet,
  type PointingConfig,
  type SpreadsheetConfig,
} from "../src/index";
import { functions } from "./functions";
import { spreadsheetCompletionSource } from "../src/complete";
import { FormulaEvent } from "../src/pointing/modes";
import { argumentHintState, setHintFocus } from "../src/hints";
import { readNotation } from "../src/config";
import { referenceText, sheetPrefix } from "../src/pointing/reference-text";
import { pointedReference, setTouched } from "../src/pointing/state";
import type { PointedReference } from "../src/pointing/types";
import { stubView } from "./stub-view";

const writes = (state: EditorState, pointed: PointedReference) => referenceText(pointed, readNotation(state), sheetPrefix(state, pointed));

function editor(doc: string, pointing: PointingConfig = {}, config: SpreadsheetConfig = {}, extensions: Extension = []) {
  const at = doc.indexOf("|");
  const text = at < 0 ? doc : doc.slice(0, at) + doc.slice(at + 1);
  const view = stubView(
    EditorState.create({
      doc: text,
      selection: { anchor: at < 0 ? text.length : at },
      extensions: [spreadsheet({ functions, ...config, pointing }), extensions],
    }),
  );
  const press = (key: string, shift = false) => {
    const binding = (config.keymap ?? pointingKeymap).find((b) => b.key === key)!;
    return (shift ? binding.shift! : binding.run!)(view);
  };
  const type = (insert: string) => {
    const head = view.state.selection.main.head;
    view.dispatch({ changes: { from: head, insert }, selection: { anchor: head + insert.length }, userEvent: "input.type" });
  };
  return {
    view,
    press,
    type,
    text: () => view.state.doc.toString(),
    mode: () => getFormulaMode(view.state),
    pointer: () => getPointer(view.state),
    state: () => view.state,
  };
}

describe("state machine", () => {
  const { Ready, Enter, Point, Edit } = FormulaMode;
  const table: Record<FormulaMode, Record<FormulaEvent, FormulaMode>> = {
    ready: {
      type: Enter,
      pointKey: Ready,
      pointMouse: Ready,
      caret: Edit,
      caretToOperand: Edit,
      toggle: Edit,
      commit: Ready,
      cancel: Ready,
      hostEdit: Ready,
    },
    enter: {
      type: Enter,
      pointKey: Point,
      pointMouse: Point,
      caret: Edit,
      caretToOperand: Enter,
      toggle: Edit,
      commit: Ready,
      cancel: Ready,
      hostEdit: Enter,
    },
    point: {
      type: Enter,
      pointKey: Point,
      pointMouse: Point,
      caret: Edit,
      caretToOperand: Edit,
      toggle: Edit,
      commit: Ready,
      cancel: Ready,
      hostEdit: Enter,
    },
    edit: {
      type: Edit,
      pointKey: Edit,
      pointMouse: Point,
      caret: Edit,
      caretToOperand: Edit,
      toggle: Enter,
      commit: Ready,
      cancel: Ready,
      hostEdit: Edit,
    },
  };
  type Editor = ReturnType<typeof editor>;
  const host: PointingConfig = { commit: () => true, cancel: () => true };

  const enterMode: Record<FormulaMode, () => Editor> = {
    ready: () => editor("=1+ ", { ...host, mode: "ready" }),
    enter: () => editor("=1+ ", host),
    point: () => {
      const e = editor("=1+ ", host);
      e.press("ArrowDown");
      return e;
    },
    edit: () => editor("=1+ ", { ...host, mode: "edit" }),
  };

  const fire: Record<FormulaEvent, (e: Editor) => void> = {
    type: (e) => e.type("2"),
    pointKey: (e) => e.press("ArrowDown"),
    pointMouse: (e) => pointAt(e.view, { row: 3, column: 3 }),
    caret: (e) => e.view.dispatch({ selection: { anchor: 1 }, userEvent: "select.pointer" }),
    caretToOperand: (e) => e.view.dispatch({ selection: { anchor: 3 }, userEvent: "select.pointer" }),
    toggle: (e) => e.press("F2"),
    commit: (e) => e.press("Enter"),
    cancel: (e) => e.press("Escape"),
    hostEdit: (e) => e.view.dispatch({ changes: { from: e.text().length, insert: "9" } }),
  };

  it("follows the table for every mode and event, and has a pointer exactly in point mode", () => {
    for (const mode of Object.values(FormulaMode)) {
      for (const event of Object.values(FormulaEvent)) {
        const e = enterMode[mode]();
        fire[event](e);
        expect(e.mode(), `${mode} + ${event}`).toBe(table[mode][event]);
        expect(e.pointer() !== null, `${mode} + ${event}`).toBe(e.mode() === "point");
      }
    }
  });

  it("an edit elsewhere, such as a collaborator's, keeps pointing", () => {
    const e = enterMode.point();
    e.view.dispatch({ changes: { from: 1, insert: " " } });
    expect(e.mode()).toBe("point");
    e.press("ArrowDown");
    expect(e.text()).toBe("= 1+ A3");
    e.view.dispatch({ changes: { from: 0, insert: " " } });
    expect(e.mode()).toBe("enter");
  });

  it("the host can set ready, enter or edit outright", () => {
    const e = enterMode.point();
    for (const mode of ["edit", "ready", "enter"] as const) {
      e.view.dispatch({ effects: setFormulaMode.of(mode) });
      expect(e.mode()).toBe(mode);
      expect(e.pointer()).toBeNull();
    }
    const before = getFormulaMode(e.state());
    e.view.dispatch({ effects: setFormulaMode.of("point" as never) });
    expect(getFormulaMode(e.state())).toBe(before);
  });
});

describe("where a reference can go", () => {
  const can = (doc: string, config: SpreadsheetConfig = {}) => canPoint(editor(doc, {}, config).state());
  it("after =, operators, brackets, separators and a range colon", () => {
    for (const doc of [
      "=",
      "= ",
      "+",
      "-",
      "=1+",
      "=1 + ",
      "=SUM(",
      "=SUM(A1,",
      "=SUM(A1, |)",
      "=SUM(|)",
      "=SUM(|,A1)",
      "=A1:",
      "=-",
      "=A1&",
      "=A1>=",
      "=A1=",
      "=(",
      "=@",
      "{=",
    ]) {
      expect(can(doc), doc).toBe(true);
    }
    expect(canPoint(editor("=", {}, {}, EditorState.readOnly.of(true)).state())).toBe(false);
    expect(can("=SUM(A1;", { dialect: commaDecimalDialect })).toBe(true);
    const unfinished = editor("=SUM(1,,");
    expect(pointAt(unfinished.view, { row: 0, column: 0 })).toBe(true);
    expect(unfinished.text()).toBe("=SUM(1,,A1");
  });
  it("not in a word, a string, a number, a field name, after an operand or outside a formula", () => {
    for (const doc of ["", "abc", "1+", "=A1", "=SU", '="a+', '="a+"', "=1", "=SUM(A1)", "=SUM(|A1)", "=A1%", "=1+|2", "=SUM(| A1)"]) {
      expect(can(doc), doc).toBe(false);
    }
    for (const doc of ["=A2.[Start ", "=A2.[", "=A2.Price "]) expect(can(doc, { dialect: excelDialect }), doc).toBe(false);
  });
  it("after an argument left unfinished, but not after text the parser skipped", () => {
    for (const doc of ["=IF(A1>,", "=SUM(A1:,", "=SUM(A1+,"]) expect(can(doc), doc).toBe(true);
    for (const doc of ["=1+2)+", "=SUM(1))+"]) expect(can(doc), doc).toBe(false);
  });
  it("after a colon or a space only where they are reference operators, and in an array everywhere", () => {
    for (const doc of ["=A1:", "=SUM(A1 ", "={", "={1,", "={1;"]) {
      expect(can(doc, { dialect: excelDialect }), doc).toBe(true);
      expect(can(doc, { dialect: googleSheetsDialect }), doc).toBe(!["=A1:", "=SUM(A1 "].includes(doc));
    }
  });
});

describe("pointing with the keyboard", () => {
  it("starts from the origin, moves, and stops at the edges", () => {
    const e = editor("=SUM(|)", { rows: 4, columns: 3 }, { origin: { row: 1, column: 1 } });
    expect(e.mode()).toBe("enter");
    expect(e.press("ArrowDown")).toBe(true);
    expect(e.text()).toBe("=SUM(B3)");
    expect(e.mode()).toBe("point");
    e.press("ArrowRight");
    e.press("ArrowRight");
    e.press("ArrowDown");
    e.press("ArrowDown");
    expect(e.text()).toBe("=SUM(C4)");
    expect(e.pointer()).toMatchObject({ from: 5, to: 7, text: "C4", head: { row: 3, column: 2 } });
    const unsized = editor("=", { rows: () => Number.NaN, columns: 2.5 });
    pointAt(unsized.view, { row: 5, column: 5 });
    expect(unsized.text()).toBe("=B6");
  });

  it("Shift+arrow stretches a range, written top-left first", () => {
    const e = editor("=", {}, { origin: { row: 2, column: 2 } });
    e.press("ArrowUp");
    e.press("ArrowUp", true);
    e.press("ArrowLeft", true);
    expect(e.text()).toBe("=B1:C2");
    expect(e.pointer()!.range).toEqual({ startRow: 0, startColumn: 1, endRow: 1, endColumn: 2 });
    e.press("ArrowDown", true);
    e.press("ArrowDown", true);
    expect(e.text()).toBe("=B2:C3");
    e.press("ArrowRight");
    expect(e.text()).toBe("=D2");
    const back = editor("=|", {}, { origin: { row: 2, column: 2 } });
    back.press("ArrowDown");
    for (const key of ["ArrowUp", "ArrowUp", "ArrowLeft"]) back.press(key, true);
    expect(back.text()).toBe("=B2:C4");
    cycleAbsolute(back.view);
    cycleAbsolute(back.view);
    expect(back.text()).toBe("=B$2:C$4");
    back.press("ArrowDown", true);
    expect(back.text()).toBe("=B$3:C$4");
  });
});

describe("modes", () => {
  it("committing tells the host which way to move: Enter, Shift+Tab, or an arrow where no reference can go", () => {
    const seen: unknown[] = [];
    const e = editor("=A1", {
      commit: (_view, direction) => {
        seen.push(direction);
        return true;
      },
    });
    expect(e.press("Mod-ArrowDown")).toBe(false);
    expect(e.press("ArrowRight")).toBe(true);
    expect([e.text(), e.mode()]).toEqual(["=A1", "ready"]);
    e.type("2");
    expect(e.press("Enter")).toBe(true);
    e.type("3");
    expect(e.press("Tab", true)).toBe(true);
    e.type("4");
    expect(e.press("ArrowDown", true)).toBe(true);
    e.type("5");
    expect(e.press("Ctrl-Enter")).toBe(true);
    e.type("6");
    expect(e.press("Ctrl-Enter", true)).toBe(true);
    expect(seen).toEqual([
      { rows: 0, columns: 1 },
      { rows: 1, columns: 0, key: "enter" },
      { rows: 0, columns: -1, key: "tab" },
      { rows: 1, columns: 0, extend: true },
      { rows: 0, columns: 0, fill: true },
      { rows: 0, columns: 0, array: true },
    ]);
    const onlyText = (typed: string) => {
      const e = editor("", { commit: () => true }, { commitOnArrow: "text" });
      e.type(typed);
      return e.press("ArrowDown");
    };
    expect([onlyText("=A1"), onlyText("Tea")]).toEqual([false, true]);
  });

  it("an arrow commits a formula until it points, and again once edit mode has come between", () => {
    const commits: string[] = [];
    const e = editor("=|", {
      commit: (view) => {
        commits.push(view.state.doc.toString());
        return true;
      },
    });
    e.press("ArrowDown");
    e.type(")");
    e.press("ArrowDown");
    e.view.dispatch({ changes: { from: 0, to: e.text().length, insert: "=SUM(A2+1" }, selection: { anchor: 9 } });
    e.press("ArrowDown");
    expect(commits).toEqual([]);
    e.press("F2");
    e.press("F2");
    e.press("ArrowDown");
    expect(commits).toEqual(["=SUM(A2+1"]);
  });

  it("a host that keeps the entry open still takes the key, so Enter adds no line break", () => {
    const e = editor("=SUM(", { commit: () => false, cancel: () => false });
    expect([e.press("Enter"), e.press("Escape")]).toEqual([true, true]);
    expect([e.text(), e.mode()]).toEqual(["=SUM(", "enter"]);
  });

  it("in edit mode an arrow key is left to the caret; in ready mode it and Enter go to the host, and a click on the grid is the grid's", () => {
    expect(editor("=1+", { mode: "edit" }).press("ArrowLeft")).toBe(false);
    const sheets = editor("=Other!$B|2:C3+1", { mode: "edit" }, { ...googleSheets, sheet: "Sheet1" });
    sheets.press("F2");
    expect(sheets.mode()).toBe("point");
    sheets.press("ArrowDown", true);
    expect(sheets.text()).toBe("=Other!$B2:C4+1");
    sheets.press("F2");
    expect(sheets.mode()).toBe("edit");
    const tap = editor("=SUM()", { mode: "edit" }, googleSheets);
    tap.view.dispatch({ selection: { anchor: 5 }, userEvent: "select" });
    tap.view.dispatch({ selection: { anchor: 6 }, userEvent: "select" });
    tap.view.dispatch({ effects: setTouched.of(true) });
    tap.view.dispatch({ selection: { anchor: 5 }, userEvent: "select" });
    expect(tap.mode()).toBe("enter");
    const keys = editor("=", {}, { sheet: "Sheet1", ...googleSheets, sheets: ["Sheet1", "Other"] });
    keys.press("ArrowRight");
    keys.press("Alt-ArrowDown");
    expect([keys.press("Ctrl-Home"), keys.text(), keys.mode()]).toEqual([true, "=Other!B1", "point"]);
    keys.press("Ctrl-e");
    expect(keys.mode()).toBe("edit");
    keys.press("Ctrl-Enter");
    expect(keys.text()).toBe("=Other!B1\n");
    const wide = editor("=", {}, { ...googleSheets, origin: { row: 0, column: 0 } });
    wide.press("Mod-ArrowRight");
    expect(wide.text()).toBe("=ZZZ1");
    const moves: unknown[] = [];
    const e = editor("=1+", { mode: "ready", commit: () => true, navigate: (_, direction) => moves.push(direction) > 0 });
    expect([e.press("Escape"), e.press("Alt-Enter"), e.press("F4")]).toEqual([false, false, false]);
    expect(e.press("ArrowDown")).toBe(true);
    expect(e.press("Enter", true)).toBe(true);
    expect(e.press("ArrowDown", true)).toBe(true);
    expect(e.press("Mod-ArrowRight")).toBe(true);
    expect(moves).toEqual([
      { rows: 1, columns: 0 },
      { rows: -1, columns: 0, key: "enter" },
      { rows: 1, columns: 0, extend: true },
      { rows: 0, columns: 1, jump: true },
    ]);
    expect([e.text(), e.mode()]).toEqual(["=1+", "ready"]);
    expect(pointAt(e.view, { row: 0, column: 0 })).toBe(false);
    expect(editor("=1", { mode: "ready", navigate: () => false }).press("ArrowDown")).toBe(false);
    e.view.dispatch({ changes: { from: 2, to: 3 }, userEvent: "delete.backward" });
    expect(e.mode()).toBe("enter");
  });
});

it("undo takes back one reference or one run of typing at a time, and returns to pointing at the reference it restores", () => {
  const e = editor("", {}, {}, history());
  e.type("=SUM(");
  e.press("ArrowDown");
  e.press("ArrowDown");
  e.type("+");
  e.press("ArrowDown");
  const undone = [1, 2, 3, 4].map(() => {
    undo(e.view);
    return [e.text(), e.mode()];
  });
  expect(undone).toEqual([
    ["=SUM(A3+", "enter"],
    ["=SUM(A3", "point"],
    ["=SUM(", "enter"],
    ["", "enter"],
  ]);
});

describe("read-only", () => {
  it("a formula to look at keeps its colors, and no key, click, list or hint acts", () => {
    for (const preset of [excel, googleSheets]) {
      const calls: string[] = [];
      const host = { mode: "enter" as const, commit: () => calls.push("commit") > 0, cancel: () => calls.push("cancel") > 0 };
      const { view, text } = editor("=SUM(A1,", host, preset, EditorState.readOnly.of(true));
      for (const binding of view.state.facet(keymap).flat()) {
        if (completionKeymap.includes(binding)) continue;
        expect(binding.run?.(view) || binding.shift?.(view) || false, binding.key ?? binding.mac).toBe(false);
      }
      expect(pointAt(view, { row: 0, column: 0 })).toBe(false);
      view.dispatch({ effects: setHintFocus.of(true) });
      expect(view.state.field(argumentHintState).tooltip).toBeNull();
      expect(spreadsheetCompletionSource(new CompletionContext(view.state, 4, true))).toBeNull();
      expect(syntaxTree(view.state).toString()).toContain("Function");
      expect([text(), calls]).toEqual(["=SUM(A1,", []]);
    }
  });
});

describe("pointing with the mouse", () => {
  it("writes, replaces and extends, in any mode, with a sheet", () => {
    const e = editor("=SUM(|)", { mode: "edit" });
    expect(pointAt(e.view, { row: 1, column: 1 })).toBe(true);
    expect(e.text()).toBe("=SUM(B2)");
    expect(e.mode()).toBe("point");
    const state = e.state();
    pointAt(e.view, { row: 1, column: 1 });
    expect(e.state()).toBe(state);
    pointAt(e.view, { row: 4, column: 3 }, { extend: true });
    expect(e.text()).toBe("=SUM(B2:D5)");
    const selected = editor("=A1+B1");
    selected.view.dispatch({ selection: { anchor: 1, head: 3 }, userEvent: "select.pointer" });
    expect(pointAt(selected.view, { row: 2, column: 2 })).toBe(true);
    expect(selected.text()).toBe("=C3+B1");
    const part = editor("=Sheet2!A1+1");
    part.view.dispatch({ selection: { anchor: 8, head: 10 }, userEvent: "select.pointer" });
    pointAt(part.view, { row: 2, column: 2 });
    expect(part.text()).toBe("=C3+1");
    expect(getActiveReference(e.state())).toMatchObject({ text: "B2:D5", from: 5, to: 10 });
    pointAt(e.view, { startRow: 0, startColumn: 0, endRow: 2, endColumn: 0 }, { sheet: "Q1 Sales" });
    expect(e.text()).toBe("=SUM('Q1 Sales'!A1:A3)");
    e.press("ArrowDown");
    expect(e.text()).toBe("=SUM('Q1 Sales'!A2)");
  });
});

describe("whole columns and rows", () => {
  it("Ctrl+Space and Shift+Space widen the reference being pointed at", () => {
    const e = editor("=SUM(|)", { rows: 100, columns: 26 });
    expect(editor("=1|").press("Ctrl-Space")).toBe(false);
    e.press("ArrowDown");
    expect(e.press("Ctrl-Space")).toBe(true);
    expect(e.text()).toBe("=SUM(A:A)");
    expect(e.mode()).toBe("point");
    expect(e.pointer()).toMatchObject({ span: "columns", range: { startRow: 0, endRow: Infinity, startColumn: 0, endColumn: 0 } });
    e.press("ArrowRight");
    expect(e.text()).toBe("=SUM(B:B)");
    e.press("ArrowRight", true);
    expect(e.text()).toBe("=SUM(B:C)");
    e.press("F4");
    expect(e.text()).toBe("=SUM($B:$C)");
    e.press("Shift-Space");
    expect(e.text()).toBe("=SUM(2:2)");
    e.press("ArrowDown", true);
    expect(e.text()).toBe("=SUM(2:3)");
    expect(e.pointer()).toMatchObject({ span: "rows", range: { startRow: 1, endRow: 2, startColumn: 0, endColumn: Infinity } });
    e.press("ArrowRight");
    expect(e.text()).toBe("=SUM(C2)");
  });

  it("a header click or drag points at whole columns or rows", () => {
    const e = editor("=SUM(|)");
    pointAt(e.view, { row: 0, column: 0 }, { span: "columns" });
    expect(e.text()).toBe("=SUM(A:A)");
    pointAt(e.view, { row: 0, column: 2 }, { span: "columns", extend: true });
    expect(e.text()).toBe("=SUM(A:C)");
    pointAt(e.view, { row: 3, column: 1 }, { extend: true });
    expect(e.text()).toBe("=SUM(A:B)");
    pointAt(e.view, { startRow: 0, startColumn: 0, endRow: 1, endColumn: 0 }, { span: "rows" });
    expect(e.text()).toBe("=SUM(1:2)");
  });
});

describe("the formula's own sheet and other sheets", () => {
  const sheets = ["Sheet1", "Prices", "Q1 Sales"];
  it("two grids on one page: the grid that was pressed says which sheet it shows", () => {
    const e = editor("=SUM(|)", {}, { sheet: "Sheet1", sheets });
    pointAt(e.view, { row: 0, column: 0 }, { sheet: "Prices" });
    pointAt(e.view, { row: 2, column: 1 }, { sheet: "Prices", extend: true });
    expect(e.text()).toBe("=SUM(Prices!A1:B3)");
    pointAt(e.view, { row: 4, column: 4 }, { sheet: "Sheet1", extend: true });
    expect(e.text()).toBe("=SUM(E5)");
  });

  it("Ctrl+PageDown and Ctrl+PageUp point at the next and previous sheet", () => {
    const e = editor("=", {}, { sheet: "Sheet1", sheets, origin: { row: 1, column: 1 } });
    e.press("ArrowDown");
    expect(e.press("Ctrl-PageDown")).toBe(true);
    expect(e.text()).toBe("=Prices!B3");
    e.press("ArrowRight", true);
    e.press("Ctrl-PageDown");
    expect(e.text()).toBe("='Q1 Sales'!B3:C3");
    e.press("Ctrl-PageDown");
    expect(e.text()).toBe("='Q1 Sales'!B3:C3");
    e.press("Ctrl-PageUp");
    e.press("Ctrl-PageUp");
    expect(e.text()).toBe("=B3:C3");
    expect(e.pointer()!.sheet).toBe("Sheet1");
    const unplaced = editor("=", {}, { sheets });
    unplaced.press("Ctrl-PageDown");
    expect(unplaced.text()).toBe("=Sheet1!A1");
  });

  it("3D references: Ctrl+Shift+PageDown, or a Shift+click on a sheet tab, runs the reference through sheets", () => {
    const e = editor("=SUM(|)", {}, { sheet: "Sheet1", sheets });
    e.press("ArrowDown");
    e.press("Ctrl-PageDown", true);
    expect(e.text()).toBe("=SUM(Sheet1:Prices!A2)");
    e.press("Ctrl-PageDown", true);
    expect(e.text()).toBe("=SUM('Sheet1:Q1 Sales'!A2)");
    expect(e.pointer()).toMatchObject({ sheet: "Sheet1", sheetTo: "Q1 Sales" });
    e.press("ArrowDown", true);
    expect(e.text()).toBe("=SUM('Sheet1:Q1 Sales'!A2:A3)");
    e.press("Ctrl-PageUp", true);
    e.press("Ctrl-PageUp", true);
    expect(e.text()).toBe("=SUM(A2:A3)");
    const inSheets = editor("=|", {}, { sheet: "Sheet1", sheets, dialect: googleSheetsDialect });
    inSheets.press("ArrowDown");
    inSheets.press("Ctrl-PageDown", true);
    expect(inSheets.text()).toBe("=Prices!A2");
    pointAt(e.view, { row: 0, column: 0 }, { sheet: "Q1 Sales" });
    pointAt(e.view, { row: 0, column: 0 }, { sheet: "Q1 Sales", sheetTo: "Prices" });
    expect(e.text()).toBe("=SUM('Prices:Q1 Sales'!A1)");
    e.press("Ctrl-PageUp");
    expect(e.text()).toBe("=SUM(Prices!A1)");
    const collapsed = editor("=|", {}, { sheet: "Sheet1", sheets: ["Sheet1", "Sheet2", "Sheet3"] });
    collapsed.press("ArrowDown");
    collapsed.press("Ctrl-PageDown", true);
    collapsed.press("Ctrl-PageDown", true);
    expect(collapsed.text()).toBe("=Sheet1:Sheet3!A2");
    collapsed.press("Ctrl-PageDown");
    expect(collapsed.text()).toBe("=Sheet2!A2");
  });

  it("starts a reference on another sheet, and leaves the keys alone when not entering", () => {
    const e = editor("=1+", {}, { sheet: "Sheet1", sheets });
    e.press("Ctrl-PageDown");
    expect(e.text()).toBe("=1+Prices!A1");
    const ready = editor("=1+", { mode: "ready" }, { sheets });
    expect(ready.press("Ctrl-PageDown")).toBe(false);
    expect(editor("=1+").press("Ctrl-PageDown")).toBe(false);
  });

  it("each sheet has its own size", () => {
    const e = editor("=", { rows: (_state, sheet) => (sheet === "Prices" ? 3 : 100), columns: 5 }, { sheet: "Sheet1", sheets });
    pointAt(e.view, { row: 50, column: 0 });
    expect(e.text()).toBe("=A51");
    e.press("Ctrl-PageDown");
    expect(e.text()).toBe("=Prices!A3");
  });
});

describe("how the pointer moves", () => {
  it("Ctrl or Cmd+arrow goes to the edge of the grid", () => {
    const e = editor("=", { rows: 20, columns: 8 }, { origin: { row: 2, column: 2 } });
    e.press("Mod-ArrowDown");
    expect(e.text()).toBe("=C20");
    e.press("Mod-ArrowRight", true);
    expect(e.text()).toBe("=C20:H20");
    e.press("Mod-ArrowUp");
    expect(e.text()).toBe("=C1");
    e.press("ArrowDown");
    e.press("Home", true);
    expect(e.text()).toBe("=A2:C2");
    e.press("Home");
    e.press("ArrowRight");
    e.press("Ctrl-Home");
    expect(e.text()).toBe("=A1");
    const own = (key: string) => {
      const first = editor("=", {}, { origin: { row: 7, column: 5 } });
      first.press(key);
      return first.text();
    };
    expect(["Home", "Ctrl-Home", "Shift-Space", "Ctrl-Space"].map(own)).toEqual(["=A8", "=A1", "=8:8", "=F:F"]);
    const steps: unknown[] = [];
    editor("=SU", { commit: (_, step) => steps.push(step) > 0 }).press("Home");
    expect(steps).toEqual([{ rows: 0, columns: 0, key: "home" }]);
    expect(editor("=SU", { mode: "edit" }).press("Home")).toBe(false);
  });

  it("the host decides where a step or a jump lands", () => {
    const seen: unknown[] = [];
    const e = editor("=", {
      move(from, by) {
        seen.push([by.rows, by.jump, by.extend, by.sheet]);
        if (by.jump) return { row: by.rows > 0 ? 5 : 0, column: from.column };
        const row = from.row + by.rows;
        return { row: row === 1 ? row + by.rows : row, column: from.column + by.columns };
      },
    });
    e.press("ArrowDown");
    expect(e.text()).toBe("=A3");
    e.press("Mod-ArrowDown", true);
    expect(e.text()).toBe("=A3:A6");
    e.press("ArrowUp");
    e.press("ArrowUp");
    e.press("ArrowUp");
    e.press("ArrowUp");
    expect(e.text()).toBe("=A1");
    expect(seen.slice(0, 2)).toEqual([
      [1, false, false, null],
      [1, true, true, null],
    ]);
    const loose = editor("=", { move: () => ({ row: Number.NaN, column: 1.4 }) });
    loose.press("ArrowDown");
    expect(loose.text()).toBe("=B1");
  });
});

describe("how a reference is written", () => {
  it("R1C1: relative to the formula's cell, and F4 fixes it", () => {
    const e = editor("=", {}, { referenceStyle: "R1C1", origin: { row: 4, column: 2 } });
    e.press("ArrowUp");
    expect(e.text()).toBe("=R[-1]C");
    e.press("ArrowRight", true);
    expect(e.text()).toBe("=R[-1]C:R[-1]C[1]");
    e.press("F4");
    expect(e.text()).toBe("=R4C3:R4C4");
    expect(e.pointer()!.range).toEqual({ startRow: 3, startColumn: 2, endRow: 3, endColumn: 3 });
    e.press("Ctrl-Space");
    expect(e.text()).toBe("=C3:C4");
    e.press("Shift-Space");
    expect(e.text()).toBe("=R[-1]:R[-1]");
    const typed = editor("=R[1]C[1]|+1", {}, { referenceStyle: "R1C1", origin: { row: 1, column: 1 } });
    const forms = [1, 2, 3, 4].map(() => {
      cycleAbsolute(typed.view);
      return typed.text();
    });
    expect(forms).toEqual(["=R3C3+1", "=R3C[1]+1", "=R[1]C3+1", "=R[1]C[1]+1"]);
  });

  it("a typed range pointed at again keeps its range operator", () => {
    const e = editor("=SUM(A1.:.B2", {}, { ...excel, repointOnToggle: true });
    e.press("F2");
    e.press("ArrowDown", true);
    expect(e.text()).toBe("=SUM(A1.:.B3");
  });

  it("the host can write its own text, such as a table column", () => {
    const e = editor("=SUM(|)", {
      formatReference: (ref) =>
        ref.span === "cells" &&
        ref.range.startColumn === 1 &&
        ref.range.endColumn === 1 &&
        ref.range.startRow === 1 &&
        ref.range.endRow === 5
          ? "Orders[Sales]"
          : null,
    });
    pointAt(e.view, { startRow: 1, startColumn: 1, endRow: 5, endColumn: 1 });
    expect(e.text()).toBe("=SUM(Orders[Sales])");
    expect(e.pointer()).toMatchObject({ text: "Orders[Sales]", from: 5, to: 18 });
    e.press("ArrowUp", true);
    expect(e.text()).toBe("=SUM(B2:B5)");
  });
});

describe("telling the host", () => {
  it("onFormulaModeChange and onPointerChange are called on a change, and not while nothing changes", () => {
    const modes: FormulaMode[] = [];
    const pointers: (string | null)[] = [];
    const e = editor("=1+", {}, {}, [
      onFormulaModeChange((mode) => modes.push(mode)),
      onPointerChange((pointer) => pointers.push(pointer?.text ?? null)),
    ]);
    e.type("2");
    e.type("+");
    e.press("ArrowDown");
    e.press("ArrowDown");
    e.type("+");
    e.type("1");
    expect(modes).toEqual(["point", "enter"]);
    expect(pointers).toEqual(["A2", "A3", null]);
  });
});

// What a pointer's text shows, and the flag of an axis it does not show, which must be off.
describe("F4", () => {
  it("after any keys, undo included, the pointer writes the text it stands on, however the range was drawn", () => {
    const keys: [string, boolean][] = [
      ["ArrowDown", false],
      ["ArrowUp", true],
      ["ArrowRight", true],
      ["F4", false],
      ["Ctrl-Space", false],
      ["Undo", false],
    ];
    const wrong: string[] = [];
    for (const a of keys)
      for (const b of keys)
        for (const c of keys)
          for (const d of keys)
            for (const keepAbsolute of [false, true]) {
              const e = editor("=SUM(|)", { rows: 100, columns: 26 }, { keepAbsolute, origin: { row: 9, column: 9 } }, history());
              for (const [key, shift] of [a, b, c, d]) {
                key === "Undo" ? undo(e.view) : e.press(key, shift);
                const pointed = pointedReference(e.state());
                if (pointed && writes(e.state(), pointed) !== e.state().sliceDoc(pointed.from, pointed.to))
                  wrong.push(`${[a, b, c, d].map(([key, shift]) => `${shift ? "Shift-" : ""}${key}`).join(" ")} → ${e.text()}`);
              }
            }
    expect(wrong.slice(0, 10)).toEqual([]);
  }, 60_000);

  it("cycles the cell at the caret where a colon is an operator, and each end of a range where it is not", () => {
    const cycled = (dialect: Dialect) => {
      const e = editor("=SUM($A1:B$2|)", {}, { dialect });
      e.press("F4");
      return e.text();
    };
    expect(cycled(excelDialect)).toBe("=SUM($A1:$B2)");
    expect(cycled(googleSheetsDialect)).toBe("=SUM(A1:$B2)");
  });

  it("cycles every reference in a selection", () => {
    const e = editor("=A1+B2:C3", { mode: "edit" });
    e.view.dispatch({ selection: { anchor: 0, head: e.text().length } });
    expect(e.press("F4")).toBe(true);
    expect(e.text()).toBe("=$A$1+$B$2:$C$3");
    expect(e.state().selection.main).toMatchObject({ from: 0, to: 15 });
  });

  it("cycles a typed reference behind a sheet, whole columns in two steps, and a range open at an end", () => {
    const cycled = (doc: string, times: number, dialect?: Dialect) => {
      const e = editor(doc, {}, { dialect });
      for (let i = 0; i < times; i++) expect(cycleAbsolute(e.view)).toBe(true);
      return e.text();
    };
    expect(cycled("=Sheet2!C3|+1", 2)).toBe("=Sheet2!C$3+1");
    expect(cycled("=SUM(A:B|)", 2)).toBe("=SUM(A:B)");
    expect(cycled("=A2:A|", 1, googleSheetsDialect)).toBe("=$A$2:$A");
  });
});

describe("what a host can ask for", () => {
  it("add keeps the reference and writes another after a separator", () => {
    const e = editor("=SUM(");
    pointAt(e.view, { row: 0, column: 0 }, { add: true });
    pointAt(e.view, { row: 2, column: 2 }, { add: true });
    expect(e.text()).toBe("=SUM(A1,C3");
    expect(e.pointer()).toMatchObject({ text: "C3", from: 8 });
    const whole = editor("=SUM(");
    pointAt(whole.view, { startRow: 0, startColumn: 2, endRow: Infinity, endColumn: 3 });
    expect(whole.text()).toBe("=SUM(C:D");
    const union = editor("=(", {}, excel);
    pointAt(union.view, { row: 0, column: 0 }, { add: true });
    pointAt(union.view, { row: 2, column: 2 }, { add: true });
    expect(union.text()).toBe("=(A1,C3");
    for (const [doc, config] of [
      ["=(", googleSheets],
      ["=", excel],
      ["=(1+", excel],
    ] as const) {
      const e = editor(doc, {}, config);
      pointAt(e.view, { row: 0, column: 0 });
      expect(canPoint(e.state(), { add: true }), doc).toBe(false);
    }
  });

  it("a range of sheets with only one sheet known is that sheet", () => {
    const e = editor("=");
    pointAt(e.view, { row: 0, column: 0 }, { sheetTo: "Sheet3" });
    expect(e.text()).toBe("=Sheet3!A1");
  });

  it("Alt+Enter breaks the line", () => {
    const e = editor("=1");
    expect(e.press("Alt-Enter")).toBe(true);
    expect(e.text()).toBe("=1\n");
  });

  it("the host moving the caret away ends pointing", () => {
    const e = editor("=1+");
    e.press("ArrowDown");
    e.view.dispatch({ selection: { anchor: 1 } });
    expect([e.mode(), e.pointer()]).toEqual(["enter", null]);
  });
});

it("a formula bar and an in-cell editor share the entry, the mode and the formula bar's undo history", () => {
  const pointing: PointingConfig = { mode: "ready", commit: () => true, cancel: () => true };
  const bar: EditorView = stubView(
    EditorState.create({ extensions: [history(), spreadsheet({ functions, pointing }), mirrorFormula(() => cell)] }),
  );
  const cell: EditorView = stubView(
    EditorState.create({ doc: "stale", extensions: [spreadsheet({ functions, pointing }), mirrorFormula(() => bar)] }),
  );
  const texts = () => [bar.state.doc.toString(), cell.state.doc.toString()];
  bar.dispatch({
    changes: { from: 0, insert: "=1+1" },
    effects: setFormulaMode.of("ready"),
    annotations: Transaction.addToHistory.of(false),
  });
  expect(texts()).toEqual(["=1+1", "=1+1"]);
  cell.dispatch({ changes: { from: 3, to: 4, insert: "2" }, userEvent: "input.type" });
  expect(getFormulaMode(bar.state)).toBe("enter");
  bar.dispatch({ changes: { from: 4, insert: "*3" }, userEvent: "input.type" });
  expect(texts()).toEqual(["=1+2*3", "=1+2*3"]);
  undo(bar);
  expect(texts()).toEqual(["=1+1", "=1+1"]);
});
