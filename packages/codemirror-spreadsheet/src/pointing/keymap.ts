import { closeCompletion, completionStatus } from "@codemirror/autocomplete";
import type { Command, KeyBinding } from "@codemirror/view";
import { spreadsheetConfig } from "../config";
import { closeArgumentHint } from "../hints";
import { cycleAbsolute } from "./absolute";
import { FormulaMode } from "./modes";
import { getFormulaMode } from "./state";
import { cancelFormula, commitFormula, insertLineBreak, pointBy, pointHome, pointSheet, pointWhole, toggleFormulaMode } from "./commands";

const arrows = [
  ["ArrowUp", -1, 0],
  ["ArrowDown", 1, 0],
  ["ArrowLeft", 0, -1],
  ["ArrowRight", 0, 1],
] as const;

const stay = { rows: 0, columns: 0 };
const closeListOrCancel: Command = (view) => {
  if (completionStatus(view.state) === "active") return closeCompletion(view);
  return (view.state.facet(spreadsheetConfig).hintClosesOnEscape && closeArgumentHint(view)) || cancelFormula(view);
};

const ignoreWhilePointing: Command = (view) => getFormulaMode(view.state) === FormulaMode.Point;

const sheetKeys = (next: string, previous: string, platform: "key" | "mac" = "key"): KeyBinding[] => [
  { [platform]: next, run: pointSheet(1), shift: pointSheet(1, { extend: true }) },
  { [platform]: previous, run: pointSheet(-1), shift: pointSheet(-1, { extend: true }) },
];

const withCtrl = (key: string, binding: Omit<KeyBinding, "key" | "mac">): KeyBinding[] => [
  { key: `Ctrl-${key}`, mac: `Cmd-${key}`, ...binding },
  { mac: `Ctrl-${key}`, ...binding },
];

const commitArray = /* @__PURE__ */ commitFormula({ ...stay, array: true });

const sharedKeys: readonly KeyBinding[] = [
  ...arrows.flatMap(([key, rows, columns]): KeyBinding[] => [
    { key, run: pointBy(rows, columns), shift: pointBy(rows, columns, { extend: true }) },
    { key: `Mod-${key}`, run: pointBy(rows, columns, { jump: true }), shift: pointBy(rows, columns, { extend: true, jump: true }) },
  ]),
  { key: "F4", run: cycleAbsolute },
  { key: "F2", run: toggleFormulaMode },
  {
    key: "Enter",
    run: commitFormula({ rows: 1, columns: 0, key: "enter" }),
    shift: commitFormula({ rows: -1, columns: 0, key: "enter" }),
  },
  { key: "Alt-Enter", run: insertLineBreak },
  { key: "Tab", run: commitFormula({ rows: 0, columns: 1, key: "tab" }), shift: commitFormula({ rows: 0, columns: -1, key: "tab" }) },
  { key: "Escape", run: closeListOrCancel },
  { key: "End", run: ignoreWhilePointing, shift: ignoreWhilePointing },
];

const excelKeys: readonly KeyBinding[] = [
  ...sheetKeys("Ctrl-PageDown", "Ctrl-PageUp"),
  ...sheetKeys("Ctrl-Alt-PageDown", "Ctrl-Alt-PageUp"),
  ...sheetKeys("Alt-ArrowRight", "Alt-ArrowLeft", "mac"),
  ...arrows.map(
    ([key, rows, columns]): KeyBinding => ({
      mac: `Ctrl-${key}`,
      run: pointBy(rows, columns, { jump: true }),
      shift: pointBy(rows, columns, { extend: true, jump: true }),
    }),
  ),
  { key: "Home", run: pointHome(), shift: pointHome({ extend: true }) },
  ...withCtrl("Home", { run: pointHome({ toFirstCell: true }), shift: pointHome({ extend: true, toFirstCell: true }) }),
  { key: "Ctrl-Space", run: pointWhole("columns") },
  { key: "Shift-Space", run: pointWhole("rows") },
  { mac: "Cmd-t", run: cycleAbsolute },
  ...withCtrl("Enter", { run: commitFormula({ ...stay, fill: true }), shift: commitArray }),
];

const googleSheetsOwnKeys: readonly KeyBinding[] = [
  ...sheetKeys("Alt-ArrowDown", "Alt-ArrowUp"),
  { key: "Ctrl-e", run: toggleFormulaMode },
];

const googleSheetsKeys: readonly KeyBinding[] = [
  ...googleSheetsOwnKeys,
  ...withCtrl("Enter", { run: insertLineBreak, shift: commitArray }),
  ...["Home", "Ctrl-Space"].map((key) => ({ key, run: ignoreWhilePointing, shift: ignoreWhilePointing })),
  ...withCtrl("Home", { run: ignoreWhilePointing, shift: ignoreWhilePointing }),
];

// A key the editor acts on goes no further, so a grid around the editor does not act on it too.
const handled = (bindings: readonly KeyBinding[]) => bindings.map((binding) => ({ ...binding, stopPropagation: true }));

/** Excel's keys for pointing, committing and cancelling. */
export const excelKeymap: readonly KeyBinding[] = handled([...sharedKeys, ...excelKeys]);
/** Google Sheets' keys for pointing, committing and cancelling. */
export const googleSheetsKeymap: readonly KeyBinding[] = handled([...sharedKeys, ...googleSheetsKeys]);
/** Excel's keys, plus the keys only Google Sheets has. */
export const pointingKeymap: readonly KeyBinding[] = handled([...sharedKeys, ...excelKeys, ...googleSheetsOwnKeys]);

const completionAlsoBinds = new Set(["Ctrl-Space", "Escape"]);
export const isAboveCompletion = (binding: KeyBinding) =>
  [binding.key, binding.mac, binding.win, binding.linux].some((key) => key && completionAlsoBinds.has(key));
