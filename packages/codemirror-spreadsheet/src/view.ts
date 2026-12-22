import {EditorState, Extension, Prec} from "@codemirror/state"
import {Decoration, DecorationSet, EditorView, KeyBinding, keymap, ViewPlugin, ViewUpdate,
        WidgetType} from "@codemirror/view"
import {writeTarget} from "./commands"
import {PointingConfig, pointingConfig} from "./config"
import {Editing, getSpreadsheetDialect, spreadsheetDialect} from "./dialect"
import {entryHistoryKeymap, excelKeymap, googleSheetsKeymap, numbersKeymap} from "./keymap"
import {referenceState} from "./references"
import {computedPointer, formulaMode, pointingHistory, pointingState, queryPlugin, queryState,
        setTouchedEffect} from "./state"

// A touch marks the state at once, since only that tells the caret move it leads to from a key's.
const touchObserver = EditorView.domEventObservers({
  touchend(_, view) {
    if (!view.state.field(pointingState).touched) view.dispatch({effects: setTouchedEffect.of(true)})
  },
  keydown(_, view) {
    if (view.state.field(pointingState).touched) view.dispatch({effects: setTouchedEffect.of(false)})
  }
})

const keymaps: Readonly<Record<Editing, readonly KeyBinding[]>> =
  {excel: excelKeymap, googleSheets: googleSheetsKeymap, numbers: numbersKeymap}

const pointingExtension: Extension = [
  pointingState,
  computedPointer,
  referenceState,
  pointingHistory,
  touchObserver,
  queryState,
  queryPlugin,
  Prec.lowest(keymap.computeN([pointingConfig], state =>
    state.facet(pointingConfig).defaultKeymap ? [entryHistoryKeymap] : [])),
  // Before completion's and the parameter hints' keys, when `pointing` is given before them.
  Prec.highest(keymap.computeN([pointingConfig, spreadsheetDialect], state =>
    state.facet(pointingConfig).defaultKeymap ? [keymaps[getSpreadsheetDialect(state).spec.editing ?? "excel"]] : []))
]

/// Returns an extension, for use with
/// [`spreadsheet`](#codemirror-spreadsheet.spreadsheet), that tracks
/// the cell's mode and points at cells with the keys of the
/// dialect's
/// [`editing`](#codemirror-spreadsheet.SpreadsheetDialectSpec.editing)
/// app or, through [`clickCell`](#codemirror-spreadsheet.clickCell),
/// the mouse. The content's `data-cell-mode` attribute names the
/// mode. Given more than once, the smallest sizes apply,
/// `defaultKeymap` needs every config, and other fields must agree.
export function pointing(config: PointingConfig = {}): Extension {
  return [pointingConfig.of(config), pointingExtension]
}

const cueMark = Decoration.widget({widget: new class extends WidgetType {
  toDOM() {
    let span = document.createElement("span")
    span.className = "cm-pointCue"
    span.setAttribute("aria-hidden", "true")
    return span
  }
  ignoreEvent() { return false }
}, side: 1})

function cues(state: EditorState): DecorationSet {
  let mode = formulaMode(state), {head} = state.selection.main
  return mode != "ready" && mode != "point" && writeTarget(state, "mouse")?.from == head
    ? Decoration.set([cueMark.range(head)]) : Decoration.none
}

// A view plugin, as `highlightActiveLine` is: deciding where a reference goes can create a state,
// which would compute a decorations facet again.
const cuePlugin = ViewPlugin.fromClass(class {
  decorations: DecorationSet
  constructor(view: EditorView) { this.decorations = cues(view.state) }
  update(update: ViewUpdate) { if (update.transactions.length) this.decorations = cues(update.state) }
}, {decorations: plugin => plugin.decorations})

const cueTheme = EditorView.baseTheme({
  ".cm-pointCue": {
    display: "inline-block",
    width: "0.6em",
    height: "0.35em",
    marginLeft: "1px",
    border: "1px solid currentColor",
    borderTop: "none",
    opacity: "0.45",
    verticalAlign: "baseline"
  }
})

/// Returns an extension, for use with
/// [`pointing`](#codemirror-spreadsheet.pointing), that marks the
/// caret with a `cm-pointCue` element wherever pointing at a cell
/// would insert a reference there, as Google Sheets does.
export function pointCue(): Extension {
  return [cuePlugin, cueTheme]
}
