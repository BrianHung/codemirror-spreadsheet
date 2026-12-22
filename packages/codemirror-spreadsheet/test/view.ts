import {autocompletion} from "@codemirror/autocomplete"
import {bracketMatching} from "@codemirror/language"
import {EditorState, Extension, Transaction, TransactionSpec} from "@codemirror/state"
import {EditorView, KeyBinding, keymap} from "@codemirror/view"
import {signatureHelp} from "codemirror-parameter-hints"
import {needsFormulaRefresh, pointing, renderBracketMatch} from "codemirror-spreadsheet"
import ist from "ist"

export type PointingConfig = NonNullable<Parameters<typeof pointing>[0]>

// Pointing with what an app adds beside it, as the demo does.
export function appSetup(config: PointingConfig): Extension {
  return [pointing(config), signatureHelp({delay: 0, needsRefresh: needsFormulaRefresh}),
          autocompletion({activateOnTypingDelay: 0, interactionDelay: 0,
                          activateOnCompletion: completion => completion.type == "class"}),
          bracketMatching({renderMatch: renderBracketMatch})]
}

type Dispatcher = (trs: readonly Transaction[], view: EditorView) => void

// What commands, the host's callbacks and mirrorFormula use of a view, without a DOM: its state,
// dispatch, update, setState and plugin. It runs no view plugins, which the webtests run in a
// browser.
export class TestView {
  readonly transactions: Transaction[] = []

  constructor(public state: EditorState, private dispatchTransactions?: Dispatcher) {}

  get view(): EditorView {
    return this as unknown as EditorView
  }

  // Bound, as commands take it from the view.
  dispatch = (...specs: [Transaction] | TransactionSpec[]) => {
    let tr = specs[0] instanceof Transaction ? specs[0] : this.state.update(...(specs as TransactionSpec[]))
    if (this.dispatchTransactions) this.dispatchTransactions([tr], this.view)
    else this.update([tr])
  }

  update(trs: readonly Transaction[]) {
    if (trs.length && trs[0].startState != this.state)
      throw new RangeError("Trying to update state with a transaction that doesn't start from the previous state.")
    this.transactions.push(...trs)
    if (trs.length) this.state = trs[trs.length - 1].state
  }

  setState(state: EditorState) {
    this.state = state
  }

  plugin(): null {
    return null
  }
}

// A state of `doc`, with the caret at `|` or at its end.
export function stateOf(doc: string, extensions: Extension): EditorState {
  let at = doc.indexOf("|"), text = doc.replace("|", "")
  return EditorState.create({doc: text, selection: {anchor: at < 0 ? text.length : at}, extensions})
}

export function testView(doc: string, extensions: Extension): TestView {
  return new TestView(stateOf(doc, extensions))
}

// Presses a key as CodeMirror does, running the bindings for it in order until one returns true.
// `Shift-X` runs a binding for `Shift-X`, or the `shift` of one for `X`.
export function press(view: TestView | EditorView, name: string,
                      bindings: readonly KeyBinding[] = view.state.facet(keymap).flat()): boolean {
  let target = view as EditorView, unshifted = name.startsWith("Shift-") ? name.slice(6) : null
  return bindings.some(binding =>
    binding.key == name && !!binding.run?.(target) ||
    unshifted != null && binding.key == unshifted && !!binding.shift?.(target))
}

export function type(view: TestView, text: string) {
  view.dispatch(view.state.replaceSelection(text), {userEvent: "input.type"})
}

// JSON writes Infinity as null, which would let a missing bound pass.
const json = (value: unknown) => JSON.stringify(value, (_, v) => v == Infinity ? "Infinity" : v)

export function istJSON(a: unknown, b: unknown) {
  ist(json(a), json(b))
}
