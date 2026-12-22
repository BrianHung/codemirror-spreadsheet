import {closeCompletion} from "@codemirror/autocomplete"
import {isolateHistory} from "@codemirror/commands"
import {Annotation, ChangeDesc, EditorState, Facet, Prec, SelectionRange, StateEffect, StateField,
        Transaction} from "@codemirror/state"
import {EditorView, logException, ViewPlugin} from "@codemirror/view"
import {FormulaMode, Pointer, pointingConfig, SettableMode} from "./config"
import {behavior, contextConfig, spreadsheetDialect} from "./dialect"
import {canStartOperand, isFormula, typedSheetAt} from "./formula"
import {describePointer, PlacedReference, placedReferenceBefore, PointedReference, referenceAt,
        writesBack} from "./pointer"
import {formulaReferences, referenceState, sameSheetIn} from "./references"

const enum FormulaEvent { Type, Caret, CaretToOperand, HostEdit }

const formulaTransitions: Readonly<Record<FormulaMode, readonly FormulaMode[]>> = {
  ready: ["enter", "edit", "edit", "ready"],
  enter: ["enter", "edit", "enter", "enter"],
  point: ["enter", "edit", "edit", "enter"],
  edit: ["edit", "edit", "edit", "edit"]
}

function mapPlaced(pointed: PlacedReference, changes: ChangeDesc): PlacedReference | null {
  if (changes.touchesRange(pointed.from, pointed.to)) return null
  let from = changes.mapPos(pointed.from, 1), to = changes.mapPos(pointed.to, -1)
  return from == pointed.from && to == pointed.to ? pointed : {...pointed, from, to}
}

/// An effect that sets the mode to `"ready"`, `"enter"` or `"edit"`,
/// as your app does when an entry starts.
export const setFormulaModeEffect = StateEffect.define<SettableMode>()

const modePhrases: Record<SettableMode, string> = {
  ready: "Ready",
  enter: "Enter mode: arrow keys choose cells",
  edit: "Edit mode: arrow keys move the caret"
}

// Point mode is spoken as enter mode, where it belongs.
export function announceMode(state: EditorState, mode: SettableMode): StateEffect<string>[] {
  let from = formulaMode(state)
  return from == mode || from == "point" && mode == "enter" ? []
    : [EditorView.announce.of(state.phrase(modePhrases[mode]))]
}

export const mirrored = Annotation.define<boolean>()

export const setPointedEffect = StateEffect.define<PlacedReference>({
  map: (pointed, changes) => mapPlaced(pointed, changes) ?? undefined
})

export const setPointerSheetEffect = StateEffect.define<string>()

// Gives a mirrored view the entry the other view's transaction ended in, positions and all, since
// the mirrored transaction carries the same changes but not the user events that decide the mode.
export const mirrorEntryEffect = StateEffect.define<PointingState>()

// Where a new reference starts, as Google Sheets' F2 sets it to the reference it points at.
export const setHomeEffect = StateEffect.define<PointedReference>()

// CodeMirror tags a tap's caret move as `select.pointer` only within 50 ms of the touch, so the
// view marks the state a touch ends in, until a key is pressed or the text or selection changes.
export const setTouchedEffect = StateEffect.define<boolean>()

export const openPickListEffect = StateEffect.define<null>()

export const cycledEffect = StateEffect.define<null>()

export function arrowsOnlyPoint(state: EditorState) {
  return isFormula(state) && behavior(state).arrowCommits == "textOnly"
}

export function isAtCaret(pointed: PlacedReference, caret: SelectionRange) {
  return caret.empty && caret.head == pointed.to
}

// A tap where a reference can go arms pointing, as a click on the grid would. A click in the text
// edits, as it does in Excel and Google Sheets.
function tapped(tr: Transaction, touched: boolean) {
  return tr.isUserEvent("select") && touched
}

function eventOf(tr: Transaction, pointed: PlacedReference | null, touched: boolean): FormulaEvent | null {
  let caret = tr.state.selection.main
  if (tr.docChanged) {
    if (tr.isUserEvent("input") || tr.isUserEvent("delete")) return FormulaEvent.Type
    return pointed && isAtCaret(pointed, caret) ? null : FormulaEvent.HostEdit
  }
  if (!tr.selection || pointed && isAtCaret(pointed, caret) && !tr.isUserEvent("select.pointer")) return null
  if (!tr.isUserEvent("select")) return pointed ? FormulaEvent.HostEdit : null
  let toOperand = caret.empty && tapped(tr, touched) && canStartOperand(tr.state, caret.head)
  return toOperand ? FormulaEvent.CaretToOperand : FormulaEvent.Caret
}

function referenceBeforeCaret(state: EditorState): PlacedReference | null {
  let caret = state.selection.main
  return caret.empty ? placedReferenceBefore(state, caret.head) : null
}

function pointedBeforeCaret(tr: Transaction): PlacedReference | null {
  return tr.isUserEvent("undo") || tr.isUserEvent("redo") ? referenceBeforeCaret(tr.state) : null
}

// A change elsewhere can make the pointer's text part of a larger reference, and new options can
// write it differently or take a dialect that lacks it.
function stillWritten(tr: Transaction, pointed: PlacedReference): PlacedReference | null {
  if (!tr.docChanged && !tr.reconfigured) return pointed
  let read = referenceAt(tr.state, pointed.to)
  if (!read || read.from != pointed.from || read.to != pointed.to) return null
  return !tr.reconfigured || writesBack(tr.state, pointed) ? pointed : null
}

function followInput(tr: Transaction, before: PointingState, pointed: PlacedReference | null): FormulaMode {
  let {state} = tr, {entry, touched} = before
  let config = behavior(state)
  let event = eventOf(tr, pointed, touched)
  let mode = event == null ? entry.mode : formulaTransitions[entry.mode][event]
  let caret = state.selection.main
  let atOperand = () => caret.empty && canStartOperand(state, caret.head)
  let movedByUser = tr.isUserEvent("select") && !tapped(tr, touched)
  let rearms = mode == "edit" && (tr.docChanged || !!tr.selection && !movedByUser) && config.pointAfterEdit
  if (rearms && atOperand()) mode = "enter"
  let keepsEditing = entry.startedInEdit && config.keepEditMode || arrowsOnlyPoint(state) && !atOperand()
  return mode == "enter" && event == FormulaEvent.Type && keepsEditing ? "edit" : mode
}

const none: readonly PointedReference[] = []

// A range through sheets is on none of them.
function visit(state: EditorState, visits: readonly PointedReference[], pointed: PointedReference) {
  return pointed.sheetTo ? visits
    : [...visits.filter(other => !sameSheetIn(state, other.sheet, pointed.sheet)), pointed]
}

// A placed reference reads back, so it is among the references, whose color it takes.
function pointerOf(state: EditorState, pointed: PlacedReference): Pointer {
  let {from, to} = pointed
  let read = formulaReferences(state).find(reference => reference.from == from && reference.to == to)
  return {...describePointer(state, pointed, state.sliceDoc(from, to)), from, to,
          key: read ? read.key : "", colorIndex: read ? read.colorIndex : 0}
}

class Entry {
  constructor(
    readonly mode: FormulaMode,
    readonly startedInEdit: boolean,
    // Pointed since it was last in edit mode, which stops Excel's arrows committing it.
    readonly hasPointed: boolean,
    // Typed since it last went into edit mode, while in it.
    readonly typedInEdit: boolean,
    readonly home: PointedReference | null,
    // The sheet Ctrl-PageDown or a click on another sheet moved the pointer to.
    readonly sheet: string | null
  ) {}

  update(tr: Transaction, mode: FormulaMode, toEnter: boolean): Entry {
    let home = this.home, sheet = this.sheet
    for (let effect of tr.effects) {
      if (effect.is(setHomeEffect)) home = effect.value
      else if (effect.is(setPointerSheetEffect)) sheet = effect.value
    }
    if (mode == "ready") home = sheet = null
    let startedInEdit = this.mode == "ready" ? mode == "edit"
      : mode != "ready" && mode != "point" && !toEnter && this.startedInEdit
    let hasPointed = mode == "point" || mode == "enter" && this.hasPointed
    let typedInEdit = mode == "edit" && this.mode == "edit" && (this.typedInEdit || tr.isUserEvent("input"))
    return mode == this.mode && startedInEdit == this.startedInEdit && hasPointed == this.hasPointed &&
      typedInEdit == this.typedInEdit && home == this.home && sheet == this.sheet ? this
      : new Entry(mode, startedInEdit, hasPointed, typedInEdit, home, sheet)
  }
}

class Pointed {
  constructor(
    readonly reference: PlacedReference,
    // The last reference pointed at on each sheet, until a new one starts.
    readonly visits: readonly PointedReference[],
    // An open pick list takes the arrows until the text changes.
    readonly pickList: boolean
  ) {}

  static start(tr: Transaction, reference: PlacedReference, visits: readonly PointedReference[]) {
    return new Pointed(reference, visit(tr.state, visits, reference), false)
  }

  update(tr: Transaction): Pointed {
    let pickList = this.pickList && !tr.docChanged || tr.effects.some(effect => effect.is(openPickListEffect))
    return pickList == this.pickList ? this : new Pointed(this.reference, this.visits, pickList)
  }

  map(changes: ChangeDesc): Pointed | null {
    let reference = mapPlaced(this.reference, changes)
    if (reference == this.reference) return this
    return reference && new Pointed(reference, this.visits, this.pickList)
  }
}

class PointingState {
  private constructor(
    readonly entry: Entry,
    readonly pointed: Pointed | null,
    readonly touched: boolean,
    // The last transaction cycled the `$` signs of the reference at the caret, so that cycling it
    // again joins that undo step, and a point that appends references moves it instead.
    readonly cycled: boolean,
    // A continuing pick or cycle keeps the time of its first edit.
    readonly editTime: number | null
  ) {}

  static create(state: EditorState): PointingState {
    let {mode} = state.facet(pointingConfig)
    return new PointingState(new Entry(mode, mode == "edit", false, false, null, null), null, false, false, null)
  }

  update(tr: Transaction): PointingState {
    let mapped = this.pointed && tr.docChanged ? this.pointed.map(tr.changes) : this.pointed
    let mode: FormulaMode | null = null, reference: PlacedReference | null = null, toEnter = false
    let touched = this.touched && !tr.docChanged && !tr.selection
    let cycled = this.cycled && !tr.docChanged && !tr.selection
    for (let effect of tr.effects) {
      if (effect.is(setFormulaModeEffect)) {
        mode = effect.value
        reference = null
        toEnter = mode == "enter"
      } else if (effect.is(setPointedEffect)) {
        mode = "point"
        reference = effect.value
      } else if (effect.is(setTouchedEffect)) {
        touched = effect.value
      } else if (effect.is(cycledEffect)) {
        cycled = true
      }
    }
    if (mode == null) {
      // Sheets leaves edit mode when the text first becomes a formula.
      toEnter = this.entry.mode == "edit" && behavior(tr.state).keepEditMode && tr.isUserEvent("input.type") &&
        !isFormula(tr.startState) && isFormula(tr.state)
      mode = toEnter ? "enter" : followInput(tr, this, mapped && mapped.reference)
      let restored = mode == "enter" || mode == "point" ? pointedBeforeCaret(tr) : null
      reference = restored ?? (mode == "point" && mapped ? stillWritten(tr, mapped.reference) : null)
      if (mode == "point" || reference) mode = reference ? "point" : "enter"
    }
    if (this.entry.mode == "ready" && mode != "ready" && behavior(tr.state).pointsAtStart) {
      reference = referenceBeforeCaret(tr.state)
      if (reference) mode = "point"
    }
    let pointed = !reference ? null : mapped && reference == mapped.reference ? mapped.update(tr)
      : Pointed.start(tr, reference, this.pointed ? this.pointed.visits : none)
    let entry = this.entry.update(tr, mode, toEnter)
    let editTime = mode == "ready" || tr.isUserEvent("undo") || tr.isUserEvent("redo") ? null
      : tr.docChanged ? tr.annotation(Transaction.time)! : tr.selection ? null : this.editTime
    return entry == this.entry && pointed == this.pointed && touched == this.touched &&
      cycled == this.cycled && editTime == this.editTime ? this
      : new PointingState(entry, pointed, touched, cycled, editTime)
  }
}

export const pointingState = StateField.define<PointingState>({
  create: state => PointingState.create(state),
  update(value, tr) {
    for (let effect of tr.effects) if (effect.is(mirrorEntryEffect)) return effect.value
    return value.update(tr)
  },
  provide: field =>
    EditorView.contentAttributes.from(field, value => ({"data-cell-mode": value.entry.mode}))
})

// Typing ends a pick, so the next pick is a step of its own.
export const pointingHistory = EditorState.transactionExtender.of(tr => {
  if (!tr.docChanged || !(tr.isUserEvent("input") || tr.isUserEvent("delete"))) return null
  let {pointed, cycled} = tr.startState.field(pointingState)
  if (!cycled && !pointed) return null
  return {annotations: isolateHistory.of("before")}
})

// The pointer reads the placed reference back, so it changes with the text, the references, the
// context and the dialect.
const pointerFacet = Facet.define<Pointer | null, Pointer | null>({combine: values => values[0] ?? null})

export const computedPointer = pointerFacet.compute(
  [pointingState, referenceState, contextConfig, spreadsheetDialect, "doc"], state => {
    let pointed = state.field(pointingState).pointed
    return pointed && pointerOf(state, pointed.reference)
  })

/// The reference being pointed at, or null.
export function currentPointer(state: EditorState): Pointer | null {
  return state.facet(pointerFacet)
}

/// The sheet the pointer is on, for the grid to show. With no
/// pointer, the sheet it was moved to, else the formula's own.
export function pointerSheet(state: EditorState): string | null {
  let moved = movedSheet(state), pointer = currentPointer(state)
  if (moved != null) return moved
  let sheet = pointer && (pointer.sheetTo ?? pointer.sheet)
  return sheet ?? state.facet(contextConfig).sheet
}

export function movedSheet(state: EditorState): string | null {
  let entry = state.field(pointingState, false)?.entry, caret = state.selection.main
  if (!entry || entry.sheet != null || entry.mode == "ready" || !caret.empty) return entry?.sheet ?? null
  let typed = typedSheetAt(state, caret.head)
  return typed ? typed.sheet : null
}

/// The entry's mode, or null without
/// [`pointing`](#codemirror-spreadsheet.pointing).
export function formulaMode(state: EditorState): FormulaMode | null {
  let field = state.field(pointingState, false)
  return field ? field.entry.mode : null
}

// Stands for a pending commit or cancel in the state. Mirrored views share it.
class RunningQuery {}

// The controllers of queries not yet answered, kept apart from the state, as autocompletion's plugin
// keeps its running queries. Any view whose state drops a query aborts it.
const controllers = new WeakMap<RunningQuery, AbortController>()

export const startQueryEffect = StateEffect.define<RunningQuery>()

export const closeQueryEffect = StateEffect.define<RunningQuery>()

// Read-only while held, so that no command changes what the host stores.
export const queryState = StateField.define<RunningQuery | null>({
  create: () => null,
  update(query, tr) {
    if (tr.docChanged) query = null
    for (let effect of tr.effects) {
      if (effect.is(startQueryEffect)) query = effect.value
      else if (effect.is(closeQueryEffect) && effect.value == query ||
               effect.is(setFormulaModeEffect) && effect.value == "ready") query = null
    }
    return query
  },
  provide: field =>
    Prec.highest(EditorState.readOnly.computeN([field], state => state.field(field) ? [true] : []))
})

// Aborts a dropped query a microtask later, so that a host still in its call may answer it. It has no
// `destroy`: `setState` destroys plugins too, and a query the new state keeps must go on.
export const queryPlugin = ViewPlugin.define(() => ({
  update(update) {
    for (let tr of update.transactions) {
      let query = runningQuery(tr.startState)
      if (query && runningQuery(tr.state) != query) queueMicrotask(() => controllers.get(query)?.abort())
    }
  }
}))

export function runningQuery(state: EditorState): RunningQuery | null {
  return state.field(queryState, false) || null
}

export function startQuery(view: EditorView,
                           call: (signal: AbortSignal) => boolean | Promise<boolean>): boolean {
  if (view.state.readOnly && !runningQuery(view.state)) return false
  let query = new RunningQuery, controller = new AbortController, {signal} = controller
  controllers.set(query, controller)
  // Closing completion dispatches a transaction. The host may switch cells in response.
  let closeList = () => {
    if (runningQuery(view.state) != query) return false
    closeCompletion(view)
    return runningQuery(view.state) == query
  }
  let accept = (stored: boolean) => {
    controllers.delete(query)
    let close = closeQueryEffect.of(query)
    view.dispatch({effects: stored && closeList()
      ? [close, setFormulaModeEffect.of("ready"), ...announceMode(view.state, "ready")] : close})
  }
  view.dispatch({effects: startQueryEffect.of(query)})
  if (!closeList()) {
    accept(false)
    return true
  }
  let answer: boolean | Promise<boolean>
  try {
    answer = call(signal)
  } catch (error) {
    accept(false)
    throw error
  }
  if (answer && typeof answer == "object" && "then" in answer)
    answer.then(stored => accept(!!stored), error => {
      if (!signal.aborted || error != signal.reason) logException(view.state, error)
      accept(false)
    })
  else accept(!!answer)
  return true
}
