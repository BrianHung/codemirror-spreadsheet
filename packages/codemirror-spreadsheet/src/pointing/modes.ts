/** The entry's modes: ready before typing, enter where the arrow keys point, point while they do, and edit where they move the caret. */
export const FormulaMode = { Ready: "ready", Enter: "enter", Point: "point", Edit: "edit" } as const;
export type FormulaMode = (typeof FormulaMode)[keyof typeof FormulaMode];

export const isSettableMode = (mode: unknown): mode is Exclude<FormulaMode, "point"> =>
  mode === "ready" || mode === "enter" || mode === "edit";

// What can change the mode: typing, pointing by key or mouse, moving the caret, F2, committing, cancelling, and edits from the host.
export const FormulaEvent = {
  Type: "type",
  PointKey: "pointKey",
  PointMouse: "pointMouse",
  Caret: "caret",
  CaretToOperand: "caretToOperand",
  Toggle: "toggle",
  Commit: "commit",
  Cancel: "cancel",
  HostEdit: "hostEdit",
} as const;
export type FormulaEvent = (typeof FormulaEvent)[keyof typeof FormulaEvent];

const { Ready, Enter, Point, Edit } = FormulaMode;

// The mode each event leads to, from each mode.
const formulaTransitions: Readonly<Record<FormulaMode, Readonly<Record<FormulaEvent, FormulaMode>>>> = {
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

export function nextMode(mode: FormulaMode, event: FormulaEvent): FormulaMode {
  return formulaTransitions[mode][event];
}
