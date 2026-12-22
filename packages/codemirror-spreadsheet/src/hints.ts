import {EditorState, StateCommand} from "@codemirror/state"
import {EditorView, ViewUpdate} from "@codemirror/view"
import {Tree} from "@lezer/common"
import {Call, callAt, closeSignatureHelp, currentSignatureHelp, ParameterInformation, showSignatureHelp, signatureFromTree,
        SignatureInformation, SignatureSource} from "codemirror-parameter-hints"
import {englishName, translator} from "lezer-spreadsheet"
import {behavior, contextConfig, formulaTree, FunctionSpec, getSpreadsheetDialect, ParameterSpec} from "./dialect"
import {followsOperandStart, isFormula, spaceFrom, tokenAt} from "./formula"
import {formulaMode} from "./state"
import {calls, closersOf, openSyntax} from "./syntax"
import {translateName} from "./translate"

export function parameterLabel(param: ParameterSpec): string {
  let label = param.type ? `${param.name}: ${param.type}` : param.name
  return param.repeating ? `...${label}` : param.optional ? `[${label}]` : label
}

export function helpLink(url: string, label: string): HTMLAnchorElement {
  let link = document.createElement("a")
  link.href = url
  link.target = "_blank"
  link.rel = "noreferrer"
  link.textContent = label
  return link
}

// The active parameter's description replaces the function's.
function documentation(view: EditorView, spec: FunctionSpec): Node {
  let active = currentSignatureHelp(view.state)?.signatures[0].activeParameter
  let param = typeof active == "number" ? spec.parameters?.[active] : undefined
  let text = param?.description ? `${param.name}: ${param.description}` : spec.description
  let docs = document.createDocumentFragment()
  if (text) docs.appendChild(document.createElement("div")).textContent = text
  if (spec.helpUrl) docs.appendChild(helpLink(spec.helpUrl, view.state.phrase("Learn more")))
  return docs
}

function signatureOf(state: EditorState, spec: FunctionSpec): SignatureInformation {
  let {config} = getSpreadsheetDialect(state), label = `${translateName(spec.name, config)}(`
  let parameters: ParameterInformation[] = []
  for (let param of spec.parameters ?? []) {
    if (parameters.length) label += `${config.argumentSeparator} `
    let from = label.length
    label += parameterLabel(param)
    parameters.push({label: [from, label.length]})
  }
  let documented = spec.description || spec.helpUrl || spec.parameters?.some(param => param.description)
  return {label: `${label}${spec.parameters ? "" : "…"})`, parameters,
          documentation: documented ? view => documentation(view, spec) : undefined}
}

const callSignature = signatureFromTree({
  ...calls,
  lookup({name}, {state}) {
    let spec = functionNamed(state, name)
    return spec ? [signatureOf(state, spec)] : null
  },
  activeParameter(signature, call) {
    let repeating = (signature.parameters ?? []).map(({label}) =>
      typeof label == "string" ? label.startsWith("...") : signature.label.startsWith("...", label[0]))
    let active = activeParameters(repeating, call)
    return active.length > 1 ? active : active.length ? active[0] : null
  }
})

export const formulaSignature: SignatureSource = context =>
  formulaMode(context.state) == "ready" ? null : callSignature(context)

/// Whether an update changes the formula's
/// [mode](#codemirror-spreadsheet.formulaMode), dialect or
/// [context](#codemirror-spreadsheet.formulaContext), which parameter
/// hints and lint marks depend on without a change to the text. Pass
/// it as the `needsRefresh` option of
/// [`signatureHelp`](#codemirror-parameter-hints.signatureHelp) and
/// of [`linter`](#lint.linter).
export function needsFormulaRefresh(update: ViewUpdate): boolean {
  let {startState, state} = update
  return formulaMode(startState) != formulaMode(state) ||
    getSpreadsheetDialect(startState) != getSpreadsheetDialect(state) || startState.facet(contextConfig) != state.facet(contextConfig)
}

/// Hides the parameter hints, or shows them for the call at the
/// caret.
export const toggleSignatureHelp: StateCommand = target => closeSignatureHelp(target) ||
  !!argumentHintAt(target.state, target.state.selection.main.head) && showSignatureHelp(target)

function functionNamed(state: EditorState, name: string): FunctionSpec | null {
  let {config, functionsByName} = getSpreadsheetDialect(state)
  return functionsByName.get(englishName(name, translator(config))) ?? null
}

// The function call the caret is in.
interface ArgumentHint {
  spec: FunctionSpec | null
  parameters: readonly number[]
  open: number
}

// While the call is open, an argument after a repeating group may start another repeat or be the
// first parameter after it.
function activeParameters(repeating: readonly boolean[], call: Call): number[] {
  let index = call.argument, groupFrom = repeating.indexOf(true)
  if (groupFrom < 0) return index < repeating.length ? [index] : []
  if (index < groupFrom) return [index]
  let groupTo = groupFrom
  while (repeating[groupTo]) groupTo++
  let groupSize = groupTo - groupFrom
  let trailing = repeating.length - groupTo
  let asTrailing = (total: number) => {
    let trailingFrom = total - trailing
    return index >= trailingFrom && trailingFrom >= groupFrom && (trailingFrom - groupFrom) % groupSize == 0
      ? groupTo + index - trailingFrom : -1
  }
  if (call.closed) {
    let at = asTrailing(call.argumentRanges.length)
    return [at >= 0 ? at : groupFrom + (index - groupFrom) % groupSize]
  }
  let repeat = groupFrom + (index - groupFrom) % groupSize
  let last = trailing ? asTrailing(index + 1) : -1
  return last >= 0 ? [repeat, last] : [repeat]
}

export function argumentHintAt(state: EditorState, pos: number): ArgumentHint | null {
  let call = callAt(state, pos, calls, formulaTree(state))
  if (!call) return null
  let spec = functionNamed(state, call.name)
  let repeating = (spec?.parameters ?? []).map(param => !!param.repeating)
  return {spec, parameters: activeParameters(repeating, call), open: call.argumentList.from}
}

// No spreadsheet closes an open array or a mismatched bracket, and none closes a sheet quote.
function missingClosers(tree: Tree, text: string): string | null {
  let {open, string, mismatched} = openSyntax(tree, text), brackets = open.filter(node => node.name != "'")
  if (mismatched || brackets.some(node => node.parent?.name == "ArrayConstant")) return null
  return (string ? '"' : "") + closersOf(brackets)
}

// A call is complete once closed after a separator, whose argument is empty, or right after the
// parenthesis of a known function that needs no argument, as `PI(`.
function mayCloseCall(state: EditorState, pos: number): boolean {
  let before = tokenAt(state, spaceFrom(state, pos), -1)
  if (before?.name == "Separator" && before.parent?.name == "ArgList") return true
  let hint = argumentHintAt(state, pos)
  return !!hint && spaceFrom(state, pos) == hint.open + 1 && !!hint.spec?.parameters?.every(param => param.optional)
}

/// The formula with its open brackets and string closed, as the
/// dialect closes them: in [`Excel`](#codemirror-spreadsheet.Excel),
/// only a lone parenthesis that completes it, as after an operand.
export function closedFormula(state: EditorState): string {
  let text = state.doc.toString()
  if (text == "=" && behavior(state).emptyFormulaClears) return ""
  let closers = isFormula(state) ? missingClosers(formulaTree(state), text) : null
  let lone = closers == ")" && (!followsOperandStart(state, text.length) || mayCloseCall(state, text.length))
  if (!closers || !behavior(state).closesAll && !lone) return text
  // Closed, a string or bracket can read differently from the open text.
  let closed = text + closers
  let tree = getSpreadsheetDialect(state).language.parser.parse(closed)
  return missingClosers(tree, closed) == "" ? closed : text
}
