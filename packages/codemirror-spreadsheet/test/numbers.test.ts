import { EditorState } from "@codemirror/state";
import type { Command, EditorView, KeyBinding } from "@codemirror/view";
import { expect, it } from "vitest";
import {
  canPoint,
  excelKeymap,
  getArgumentHint,
  getPointer,
  getReferences,
  type GridStep,
  moveReference,
  pointAt,
  spreadsheet,
} from "../src/index";
import { functions } from "./functions";
import { stubView } from "./stub-view";

// Apple Numbers, built from the public API alone. Its plain arrows move the caret; Option+arrow adds a reference counted
// from the formula's cell, joined to an operand before it by + or, in a call, by the argument separator.
const origin = { row: 4, column: 2 };

function addReference(rows: number, columns: number, extend = false): Command {
  return (view) => {
    const { state } = view;
    const joins = getPointer(state) !== null || !canPoint(state);
    const joiner = getArgumentHint(state) ? "," : "+";
    const joined = joins ? state.update(state.replaceSelection(joiner), { userEvent: "input.type" }) : null;
    if (joined && !canPoint(joined.state)) return false;
    if (joined) view.dispatch(joined);
    const to = { row: origin.row + rows, column: origin.column + columns };
    const cell = extend ? { startRow: origin.row, startColumn: origin.column, endRow: to.row, endColumn: to.column } : to;
    return pointAt(view, cell);
  };
}

const arrows = [
  ["ArrowUp", -1, 0],
  ["ArrowDown", 1, 0],
  ["ArrowLeft", 0, -1],
  ["ArrowRight", 0, 1],
] as const;

const numbersKeymap: KeyBinding[] = [
  ...arrows.map(([key, rows, columns]) => ({
    key: `Alt-${key}`,
    run: addReference(rows, columns),
    shift: addReference(rows, columns, true),
  })),
  ...excelKeymap.filter((binding) => ["Enter", "Tab", "Escape", "F4"].includes(binding.key ?? "")),
];

function numbers() {
  const commits: GridStep[] = [];
  const view = stubView(
    EditorState.create({
      extensions: spreadsheet({
        functions,
        origin,
        keymap: numbersKeymap,
        pointing: { commit: (_, direction) => commits.push(direction) > 0, cancel: () => true },
      }),
    }),
  );
  const type = (text: string) => view.dispatch(view.state.replaceSelection(text), { userEvent: "input.type" });
  const press = (key: string, shift = false) => {
    const binding = numbersKeymap.find((b) => b.key === key)!;
    return (shift ? binding.shift! : binding.run!)(view);
  };
  return { view, type, press, commits, text: () => view.state.doc.toString() };
}

it("Numbers: Option+arrow adds a reference from the formula's cell, joined by + or, in a call, by a comma", () => {
  const sum = numbers();
  sum.type("=");
  sum.press("Alt-ArrowDown");
  expect(sum.text()).toBe("=C6");
  sum.press("Alt-ArrowDown");
  expect(sum.text()).toBe("=C6+C6");
  sum.press("Alt-ArrowRight", true);
  expect(sum.text()).toBe("=C6+C6+C5:D5");
  sum.type("+");
  sum.press("Alt-ArrowUp");
  expect(sum.text()).toBe("=C6+C6+C5:D5+C4");

  const call = numbers();
  call.type("=SUM(");
  call.press("Alt-ArrowDown");
  call.press("Alt-ArrowDown");
  expect(call.text()).toBe("=SUM(C6,C6");

  const number = numbers();
  number.type("=1");
  number.press("Alt-ArrowDown");
  expect(number.text()).toBe("=1+C6");
  number.press("Enter");
  expect(number.commits).toMatchObject([{ rows: 1, columns: 0 }]);
});

it("Numbers: Option+arrow adds nothing where no operand can follow, such as in a string", () => {
  const text = numbers();
  text.type('="a');
  expect(text.press("Alt-ArrowDown")).toBe(false);
  expect(text.text()).toBe('="a');
});

// A reference is one token: a click on it selects all of it, as a host's mousedown handler would, beside
// EditorView.atomicRanges over getReferences so the caret steps over it.
function clickToken(view: EditorView, pos: number) {
  const token = getReferences(view.state).find((reference) => reference.from <= pos && pos <= reference.to);
  if (token) view.dispatch({ selection: { anchor: token.from, head: token.to }, userEvent: "select.pointer" });
}

it("Numbers: a click on a reference token selects it, and a click or a drag on the grid replaces it", () => {
  const sheet = numbers();
  sheet.type("=SUM(A1,B2)+1");
  clickToken(sheet.view, 9);
  expect(pointAt(sheet.view, { row: 3, column: 3 })).toBe(true);
  expect(sheet.text()).toBe("=SUM(A1,D4)+1");
  const dragged = getReferences(sheet.view.state)[1]!;
  sheet.view.dispatch(moveReference(sheet.view.state, dragged, { startRow: 3, startColumn: 3, endRow: 4, endColumn: 4 })!);
  expect(sheet.text()).toBe("=SUM(A1,D4:E5)+1");
  expect(getPointer(sheet.view.state)?.text).toBe("D4:E5");
});
