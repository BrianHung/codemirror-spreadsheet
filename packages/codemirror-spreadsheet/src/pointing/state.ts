import { isolateHistory } from "@codemirror/commands";
import { Annotation, EditorState, type Extension, type SelectionRange, StateEffect, StateField, type Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { spreadsheetConfig } from "../config";
import { onChange } from "../listener";
import { pointingConfig } from "./config";
import { FormulaEvent, FormulaMode, isSettableMode, nextMode } from "./modes";
import { canStartOperand } from "../operand";
import { isFormula } from "../formula";
import { placedReferenceAt, referenceAt } from "./reference-at";
import { describePointer } from "./reference-text";
import type { PlacedReference, Pointer, PointerSource, PointingState } from "./types";

export const setPointed = /* @__PURE__ */ Annotation.define<{ pointed: PlacedReference; source: PointerSource }>();
export const modeEvent = /* @__PURE__ */ StateEffect.define<FormulaEvent>();
/** An effect that sets the mode to any but point. */
export const setFormulaMode = /* @__PURE__ */ StateEffect.define<Exclude<FormulaMode, "point">>();

export const setTouched = /* @__PURE__ */ StateEffect.define<boolean>();
// CodeMirror tags a tap's caret move as `select.pointer` only within 50 ms of the touch.
export const touched = /* @__PURE__ */ StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setTouched)) return effect.value;
    return value && !tr.selection && !tr.docChanged;
  },
});

const byPointer = (tr: Transaction) =>
  tr.isUserEvent("select.pointer") || (tr.isUserEvent("select") && tr.startState.field(touched, false) === true);

// Where an arrow never commits a formula, enter mode is where it points and edit mode where it moves the caret.
export const arrowsOnlyPoint = (state: EditorState) => isFormula(state) && state.facet(spreadsheetConfig).commitOnArrow === "text";

export const isAtCaret = (pointed: PlacedReference, caret: SelectionRange) => caret.empty && caret.head === pointed.to;

function eventOf(tr: Transaction, pointed: PlacedReference | null): FormulaEvent | null {
  const pointing = tr.annotation(setPointed);
  if (pointing) return pointing.source === "mouse" ? FormulaEvent.PointMouse : FormulaEvent.PointKey;
  if (tr.docChanged) {
    if (tr.isUserEvent("input") || tr.isUserEvent("delete")) return FormulaEvent.Type;
    const caret = tr.state.selection.main;
    const keeps =
      pointed &&
      isFormula(tr.state) &&
      !tr.changes.touchesRange(pointed.from, pointed.to) &&
      caret.empty &&
      caret.head === tr.changes.mapPos(pointed.to, 1);
    return keeps ? null : FormulaEvent.HostEdit;
  }
  const caret = tr.state.selection.main;
  if (!tr.selection || (pointed && isAtCaret(pointed, caret))) return null;
  if (!tr.isUserEvent("select")) return pointed ? FormulaEvent.HostEdit : null;
  const toOperand = caret.empty && byPointer(tr) && canStartOperand(tr.state, caret.head);
  return toOperand ? FormulaEvent.CaretToOperand : FormulaEvent.Caret;
}

// Undo and redo put the caret back where it was, so a reference that ends there is the one that was pointed at.
// Undo, redo and moveReference can leave a reference ending at the caret, which is pointed at again.
function pointedBeforeCaret(tr: Transaction): PlacedReference | null {
  const caret = tr.state.selection.main;
  const rewrites = tr.isUserEvent("undo") || tr.isUserEvent("redo") || tr.isUserEvent("input.reference");
  if (!rewrites || !caret.empty) return null;
  const pointed = placedReferenceAt(tr.state, caret.head);
  return pointed?.to === caret.head ? pointed : null;
}

function mapped(pointed: PlacedReference | null, tr: Transaction): PlacedReference | null {
  if (!pointed || !tr.docChanged) return pointed;
  if (tr.changes.touchesRange(pointed.from, pointed.to)) return null;
  const from = tr.changes.mapPos(pointed.from, 1);
  const to = tr.changes.mapPos(pointed.to, 1);
  // A change elsewhere can make the pointer's text part of a larger reference.
  const read = referenceAt(tr.state, to);
  return read && read.from === from && read.to === to ? { ...pointed, from, to } : null;
}

export const pointingState = /* @__PURE__ */ StateField.define<PointingState>({
  create: (state) => ({ mode: state.facet(pointingConfig).mode ?? FormulaMode.Enter, pointed: null, hasPointed: false }),
  update(value, tr) {
    let mode = value.mode;
    const event = eventOf(tr, value.pointed);
    if (event) mode = nextMode(mode, event);
    for (const effect of tr.effects) {
      if (effect.is(modeEvent)) mode = nextMode(mode, effect.value);
      else if (effect.is(setFormulaMode) && isSettableMode(effect.value)) mode = effect.value;
    }
    const caret = tr.state.selection.main;
    const movedByKey = tr.isUserEvent("select") && !byPointer(tr);
    const rearms =
      mode === FormulaMode.Edit && (tr.docChanged || (!!tr.selection && !movedByKey)) && tr.state.facet(spreadsheetConfig).pointAfterEdit;
    if (rearms && caret.empty && canStartOperand(tr.state, caret.head)) mode = FormulaMode.Enter;
    const typedPastOperand = event === FormulaEvent.Type && !(caret.empty && canStartOperand(tr.state, caret.head));
    if (mode === FormulaMode.Enter && typedPastOperand && arrowsOnlyPoint(tr.state)) mode = FormulaMode.Edit;
    const restored = mode === FormulaMode.Enter || mode === FormulaMode.Point ? pointedBeforeCaret(tr) : null;
    if (restored) mode = FormulaMode.Point;
    const pointed = mode === FormulaMode.Point ? (tr.annotation(setPointed)?.pointed ?? restored ?? mapped(value.pointed, tr)) : null;
    if (mode === FormulaMode.Point && !pointed) mode = FormulaMode.Enter;
    const hasPointed = mode === FormulaMode.Point || (mode === FormulaMode.Enter && value.hasPointed);
    return mode === value.mode && pointed === value.pointed && hasPointed === value.hasPointed ? value : { mode, pointed, hasPointed };
  },
});

// Starting or leaving a reference is a new undo step; moving the one being pointed at joins the last.
export const pointingHistory = /* @__PURE__ */ EditorState.transactionExtender.of((tr) => {
  if (!tr.docChanged) return null;
  const before = pointedReference(tr.startState);
  const written = tr.annotation(setPointed)?.pointed;
  const isolates = written ? !before || written.from !== tr.changes.mapPos(before.from, -1) : !!before;
  return isolates ? { annotations: isolateHistory.of("before") } : null;
});

export const pointedReference = (state: EditorState): PlacedReference | null => state.field(pointingState, false)?.pointed ?? null;

/** The reference being pointed at, or null. */
export function getPointer(state: EditorState): Pointer | null {
  const pointed = pointedReference(state);
  if (!pointed) return null;
  const { from, to } = pointed;
  return { from, to, ...describePointer(state, pointed, state.sliceDoc(from, to)) };
}

/** Calls back when the pointer changes. */
export function onPointerChange(callback: (pointer: Pointer | null, view: EditorView) => void): Extension {
  return onChange(pointedReference, (_, view) => callback(getPointer(view.state), view));
}

/** The current mode, or null without pointing. */
export function getFormulaMode(state: EditorState): FormulaMode | null {
  return state.field(pointingState, false)?.mode ?? null;
}

/** Calls back when the mode changes. */
export function onFormulaModeChange(callback: (mode: FormulaMode, view: EditorView) => void): Extension {
  return onChange(getFormulaMode, (mode, view) => mode && callback(mode, view));
}
