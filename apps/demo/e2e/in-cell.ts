import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import {
  type CellPosition,
  closedFormula,
  type GridStep,
  mirrorFormula,
  type SpreadsheetConfig,
  setFormulaMode,
  sharedHistory,
  spreadsheet,
} from "codemirror-spreadsheet";

const cells = new Map<string, string>([["0,0", "=1"]]);
let active: CellPosition = { row: 0, column: 0 };
const key = ({ row, column }: CellPosition) => `${row},${column}`;

const options = {
  functions: [{ name: "SUM" }],
  sheet: "Sheet1",
  sheets: ["Sheet1", "Sheet2"],
  origin: () => active,
  pointing: {
    mode: "ready",
    commit(view: EditorView, { rows, columns }: GridStep) {
      cells.set(key(active), closedFormula(view.state));
      active = { row: active.row + rows, column: active.column + columns };
      showActiveCell();
      return true;
    },
    cancel() {
      showActiveCell();
      return true;
    },
  },
} satisfies SpreadsheetConfig;

const barExtensions = [history(), keymap.of([...defaultKeymap, ...historyKeymap]), spreadsheet(options), mirrorFormula(() => cell)];
const cellExtensions = [sharedHistory(() => bar), keymap.of(defaultKeymap), spreadsheet(options), mirrorFormula(() => bar)];
const bar: EditorView = new EditorView({ parent: document.querySelector<HTMLElement>("#formula-bar")!, extensions: barExtensions });
const cell: EditorView = new EditorView({ parent: document.querySelector<HTMLElement>("#cell")!, extensions: cellExtensions });

function showActiveCell() {
  const doc = cells.get(key(active)) ?? "";
  bar.setState(EditorState.create({ doc, extensions: barExtensions }));
  cell.setState(EditorState.create({ doc, extensions: cellExtensions }));
}

function startEntry(typed?: string) {
  const end = typed?.length ?? cell.state.doc.length;
  cell.dispatch({
    changes: typed === undefined ? [] : { from: 0, to: cell.state.doc.length, insert: typed },
    selection: { anchor: end },
    effects: setFormulaMode.of(typed === undefined ? "edit" : "enter"),
  });
  cell.focus();
}

showActiveCell();
Object.assign(window, { startEntry, cells: () => Object.fromEntries(cells) });
