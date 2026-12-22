import {historyKeymap, isolateHistory, redo, undo} from "@codemirror/commands"
import {Annotation, ChangeSpec, Extension, StateEffect, Transaction, TransactionSpec} from "@codemirror/state"
import {EditorView, KeyBinding, keymap} from "@codemirror/view"
import {closeQueryEffect, mirrored, mirrorEntryEffect, pointingState, runningQuery, startQueryEffect} from "./state"

// The other view gets no userEvent, as a remote change has none, since one would start completion
// or parameter hints there, or take focus. History joins a change without one, so a change whose
// event wouldn't join, as a paste, is isolated instead.
function mirror(tr: Transaction, target: EditorView, shared: readonly StateEffect<unknown>[]): TransactionSpec | null {
  // Each view reads the entry anew under new options, which both are given.
  let entry = tr.reconfigured ? null : tr.state.field(pointingState, false)
  let changesEntry = !!entry && entry != tr.startState.field(pointingState, false)
  // Queries go by value, so that a view holding another, or none, ignores a release.
  let asked = runningQuery(tr.startState)
  let queries = tr.effects.filter(effect => effect.is(startQueryEffect) || effect.is(closeQueryEffect))
  if (!tr.docChanged && !tr.selection && !changesEntry && !queries.length && !shared.length) return null
  let {doc} = target.state, sameDoc = doc.eq(tr.startState.doc)
  // The views went apart. Only a view that writes brings the other into line; one left behind, as a
  // view about to close, is not followed, though its queries are.
  if ((!sameDoc || runningQuery(target.state) != asked) && !tr.docChanged)
    return queries.length ? {effects: queries, annotations: mirrored.of(true)} : null
  let changes: ChangeSpec = sameDoc ? tr.changes
    : doc.eq(tr.state.doc) ? [] : {from: 0, to: doc.length, insert: tr.state.doc}
  let effects: StateEffect<unknown>[] = entry ? [...shared, mirrorEntryEffect.of(entry), ...queries] : [...shared, ...queries]
  let userEvent = tr.annotation(Transaction.userEvent)
  let annotations: Annotation<unknown>[] =
    [mirrored.of(true), Transaction.addToHistory.of(tr.annotation(Transaction.addToHistory) != false)]
  // History joins by time, which a mirrored change keeps.
  annotations.push(Transaction.time.of(tr.annotation(Transaction.time)!))
  let isolate = tr.annotation(isolateHistory)
  if (tr.docChanged && userEvent && !/^(input\.type|delete)($|\.)/.test(userEvent))
    isolate = isolate == "after" || isolate == "full" ? "full" : "before"
  if (isolate) annotations.push(isolateHistory.of(isolate))
  return {changes, selection: tr.state.selection, effects, annotations,
          scrollIntoView: tr.scrollIntoView}
}

/// A
/// [`dispatchTransactions`](#view.EditorViewConfig.dispatchTransactions)
/// for one of two views that show the same entry, such as a formula
/// bar and an in-cell editor, which also dispatches the entry's
/// changes to the view `other` returns.
///
/// Give both views the same
/// [`spreadsheet`](#codemirror-spreadsheet.spreadsheet),
/// [`formulaContext`](#codemirror-spreadsheet.formulaContext) and
/// [`pointing`](#codemirror-spreadsheet.pointing) options, one of
/// them [`history`](#commands.history) and the other
/// [`sharedHistory`](#codemirror-spreadsheet.sharedHistory). Give
/// both views new states together.
///
/// `sharedEffects` selects additional effects to mirror, as in
/// CodeMirror's collaboration extension. Defaults to none. The
/// receiving view must have the extensions that read those effects.
export function mirrorFormula(
  other: () => EditorView | null,
  options: {sharedEffects?: (tr: Transaction) => readonly StateEffect<unknown>[]} = {}
): (trs: readonly Transaction[], view: EditorView) => void {
  return (trs, view) => {
    view.update(trs)
    let target = other()
    if (target) for (let tr of trs) {
      let spec = tr.annotation(mirrored) ? null : mirror(tr, target, options.sharedEffects?.(tr) ?? [])
      if (spec) target.dispatch(spec)
    }
  }
}

/// Runs this editor's undo and redo in the editor `owner` returns,
/// when it returns one.
export function sharedHistory(owner: () => EditorView | null): Extension {
  let bindings: KeyBinding[] = []
  for (let binding of historyKeymap) {
    let {run} = binding
    if (run) bindings.push({...binding, run: () => {
      let target = owner()
      return !!target && run(target)
    }})
  }
  return [
    keymap.of(bindings),
    EditorView.domEventHandlers({
      // The browser's own undo must not touch this editor while the owner keeps its history.
      beforeinput(event) {
        let command = event.inputType == "historyUndo" ? undo : event.inputType == "historyRedo" ? redo : null
        let target = command && owner()
        if (!command || !target) return false
        event.preventDefault()
        return command(target)
      }
    })
  ]
}
