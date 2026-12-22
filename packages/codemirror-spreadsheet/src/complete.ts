import {Completion, CompletionResult, CompletionSource, insertCompletionText, pickedCompletion,
        snippet} from "@codemirror/autocomplete"
import {EditorState} from "@codemirror/state"
import {EditorView} from "@codemirror/view"
import {SyntaxNode} from "@lezer/common"
import {foldName, specialItems} from "lezer-spreadsheet"
import {behavior, contextConfig, formulaTree, getSpreadsheetDialect, ParameterSpec, SpreadsheetDialect,
        TableSpec} from "./dialect"
import {canStartOperand, enclosing, followsOperandStart, isFormula, operandMayEndAt, spaceFrom, spaceTo,
        tokenAt} from "./formula"
import {argumentHintAt, helpLink, parameterLabel} from "./hints"
import {findTable, quoteSheetName, readsAs, sheetTable, tablePrefix} from "./references"
import {isLambdaArgs, scopeNames} from "./scope"
import {errorTokens, notCompletable, wordTokens} from "./syntax"
import {translateFormula, translateName} from "./translate"

const FirstListedBoost = 99, LocalNameBoost = 90

// Whether the text reads as the start of one token, which ends where the dialect's lexicon ends it.
function wordOnly(_text: string, from: number, to: number, state: EditorState): boolean {
  let token = formulaTree(state).resolveInner(from, 1)
  return to > from && token.from == from && !token.firstChild && !token.type.isError && token.to >= to
}

// Letters alone never read as a cell, except R1C1's R, C and RC. Any other text asks `update`,
// which knows.
function lettersOnly(text: string, from: number, to: number, state: EditorState): boolean {
  return !/^r?c?$|[\d$]/i.test(text) && wordOnly(text, from, to, state)
}

function applyText(view: EditorView, completion: Completion, text: string, from: number, to: number) {
  view.dispatch({...insertCompletionText(view.state, text, from, to),
                 annotations: pickedCompletion.of(completion)})
}

type Apply = (view: EditorView, completion: Completion, from: number, to: number) => void

// Passed to the input handlers, as if typed, so that what the host does with typed text,
// such as closeBrackets pairing a bracket, happens here too.
function typeText(view: EditorView, text: string) {
  let {from, to} = view.state.selection.main
  let insert = () => view.state.update(view.state.replaceSelection(text), {scrollIntoView: true, userEvent: "input.type"})
  if (!view.state.facet(EditorView.inputHandler).some(handler => handler(view, from, to, text, insert)))
    view.dispatch(insert())
}

function applyWithSuffix(text: string | null, suffix: string): Apply {
  return (view, completion, from, to) => {
    let follows = view.state.sliceDoc(to, to + suffix.length) == suffix
    applyText(view, completion, text ?? completion.label, from, to)
    if (!follows) typeText(view, suffix)
  }
}

const noValues: readonly never[] = []

const checkedCache = new WeakMap<object, WeakMap<SpreadsheetDialect, Map<string, readonly Completion[]>>>()

// The completions of a list's items that read back where they are written, kept per list, dialect,
// place and phrase, as lang-javascript caches a scope's.
function checked<T>(state: EditorState, list: readonly T[], array: boolean, phrase: string,
                    complete: (item: T, dialect: SpreadsheetDialect, index: number) => Completion | null):
    readonly Completion[] {
  let dialect = getSpreadsheetDialect(state), key = `${array} ${phrase}`
  let byDialect = checkedCache.get(list) ?? new WeakMap
  checkedCache.set(list, byDialect)
  let byKey = byDialect.get(dialect) ?? new Map
  byDialect.set(dialect, byKey)
  let completions = byKey.get(key)
  if (!completions) byKey.set(key, completions = list.map((item, i) => complete(item, dialect, i)).filter(c => c != null))
  return completions
}

// `TRUE(` reads as a call, but TRUE completes as a boolean.
function functionCompletions(state: EditorState, array: boolean): readonly Completion[] {
  let learnMore = state.phrase("Learn more")
  return checked(state, getSpreadsheetDialect(state).functions, array, learnMore, (fn, dialect) => {
    let {config} = dialect, {helpUrl, parameters} = fn, label = translateName(fn.name, config)
    return readsAs(state, "function", label, array) &&
      !config.booleans.some(name => foldName(translateName(name, config)) == foldName(label)) ? {
      label,
      type: "function",
      detail: parameters && `(${parameters.map(parameterLabel).join(`${config.argumentSeparator} `)})`,
      info: helpUrl ? () => functionInfo(fn.description ?? null, helpUrl, learnMore) : fn.description,
      boost: fn.boost,
      apply: applyFunction(label, parameters, config.argumentSeparator)
    } : null
  })
}

// Numbers writes a function's parameters as placeholders, the first selected, leaving out repeating
// ones, which follow their first instance. Tab from the last goes past the call. The parser reads a
// `(` after spaces as the call's too.
function applyFunction(label: string, parameters: readonly ParameterSpec[] | undefined, separator: string): Apply {
  return (view, completion, from, to) => {
    if (tokenAt(view.state, spaceTo(view.state, to), 1)?.name == "(") return applyText(view, completion, label, from, to)
    if (!parameters || !behavior(view.state).writesParameters)
      return applyWithSuffix(label, "(")(view, completion, from, to)
    let fields = parameters.filter(param => !param.repeating)
      .map((param, i) => `\${${i + 1}:${param.name.replace(/[{}]/g, "")}}`).join(`${separator} `)
    snippet(`${label}(${fields})\${0}`)(view, completion, from, to)
  }
}

function functionInfo(description: string | null, helpUrl: string, learnMore: string): HTMLElement {
  let dom = document.createElement("div")
  if (description) dom.append(`${description} `)
  dom.append(helpLink(helpUrl, learnMore))
  return dom
}

const plainColumn = /^[\p{L}\p{N}_]+$/u
const needsOwnBrackets = /[\t\n\r,:.[\]#'"{}$^&*+=\-></]/

interface SpecifierPlace {
  from: number
  nested: boolean
  first: boolean
  thisRow: boolean
}

function specifierPlace(state: EditorState, reference: SyntaxNode, pos: number): SpecifierPlace | null {
  let depth = 0, afterItem = false
  let place = {from: pos, nested: false, first: true, thisRow: false}
  for (let cursor = reference.cursor(); cursor.next() && cursor.from < pos;) {
    let {name} = cursor
    afterItem = name == "]"
    if (name == "[") depth++
    else if (name == "]") depth--
    else if (depth == 1 && (name == "Separator" || name == ":")) place.first = false
    else if (name == "SpecialItem" && state.sliceDoc(cursor.from, cursor.to) == "@") place.thisRow = true
    else if ((name == "ColumnName" || name == "SpecialItem") && cursor.to == pos) place.from = cursor.from
  }
  // A column is written only where no item follows.
  if (depth < 1 || afterItem || place.from == pos && reference.resolveInner(pos, 1).name == "[") return null
  return {...place, nested: depth > 1}
}

function columnCompletions(state: EditorState, table: TableSpec | null,
                           place: SpecifierPlace): CompletionResult {
  let {config} = getSpreadsheetDialect(state)
  let written = (text: string, plain: boolean): Completion["apply"] => {
    if (place.nested) return applyWithSuffix(text, "]")
    if (!place.first) return applyWithSuffix(`[${text}]`, "")
    return applyWithSuffix(plain ? text : `[${text}]`, "]")
  }
  let columns: Completion[] = []
  for (let [i, name] of (table ? table.columns : []).entries()) {
    let escaped = name.replace(/['#@[\]]/g, "'$&")
    // The grammar reads a column's name without the spaces around it.
    if (readsAs(state, "column", escaped.replace(/^ +| +$/g, ""), false)) columns.push({
      label: escaped,
      type: "property",
      detail: state.phrase("column"),
      boost: Math.max(1, FirstListedBoost - i),
      apply: written(escaped, place.thisRow ? plainColumn.test(name) : !needsOwnBrackets.test(name))
    })
  }
  let labels = specialItems.filter(item => config.tableShorthand || item != "#This Row")
    .map(item => translateName(item, config))
  let items = place.first && !place.thisRow
    ? labels.map((label): Completion => ({label, type: "keyword", boost: -1, apply: written(label, true)}))
      : []
  return {from: place.from, options: [...columns, ...items], validFor: /^(?![@ ])[^[\],:;]*$/}
}

// Numbers names a table before a reference, as in `Orders::B2`, and other dialects before columns.
function tableCompletions(state: EditorState, array: boolean): readonly Completion[] {
  return checked(state, state.facet(contextConfig).tables, array, state.phrase("table"), (table, dialect) => {
    let prefix = dialect.config.tablePrefixes
    return readsAs(state, prefix ? "tablePrefix" : "table", table.name, array) ? {
      label: table.name,
      type: "class",
      detail: state.phrase("table"),
      info: table.description,
      apply: applyWithSuffix(null, prefix ? "::" : "[")
    } : null
  })
}

interface OpenQuote {
  from: number
  keep: boolean
}

function openQuoteOf(node: SyntaxNode): SyntaxNode | null {
  let start = node.parent && node.parent.name == "SheetRange" ? node.parent : node
  for (let at: SyntaxNode | null = start; at; at = at.prevSibling)
    if (at.name == "'") return at.prevSibling ? null : at
  return null
}

function sheetTablePrefix(state: EditorState, sheet: string): string | null {
  let table = sheetTable(state, sheet)
  return table && readsAs(state, "sheetPrefix", sheet, false) ? tablePrefix(sheet, table) : null
}

const android = typeof navigator == "object" && /Android\b/.test(navigator.userAgent)

// Numbers never writes `!`: typed after a sheet's name, it writes the sheet's prefix instead.
export const sheetPrefixInput = EditorView.inputHandler.of((view, from, to, insert) => {
  let {state} = view, sel = state.selection.main
  if ((android ? view.composing : view.compositionStarted) || state.readOnly || insert != "!" ||
      from != sel.from || to != sel.to || !getSpreadsheetDialect(state).config.tablePrefixes)
    return false
  for (let sheet of state.facet(contextConfig).sheets) {
    let start = from - sheet.length, prefix = sheetTablePrefix(state, sheet)
    if (!prefix || start < 0 || foldName(state.sliceDoc(start, from)) != foldName(sheet) ||
        !followsOperandStart(state, start) || !operandMayEndAt(state, to)) continue
    view.dispatch(state.update({changes: {from: start, to, insert: prefix},
                                selection: {anchor: start + prefix.length}, scrollIntoView: true,
                                userEvent: "input.type"}))
    return true
  }
  return false
})

function sheetCompletion(state: EditorState, name: string, quote: OpenQuote | null): Completion | null {
  let quoted = name.replace(/'/g, "''")
  let sheet = {label: quote ? quoted : name, type: "namespace", detail: state.phrase("sheet")}
  if (getSpreadsheetDialect(state).config.tablePrefixes) {
    let prefix = sheetTablePrefix(state, name)
    if (!prefix || quote) return null
    return {...sheet, apply: (view, completion, from, to) => applyText(view, completion,
      view.state.sliceDoc(to, to + 2) == "::" ? name : prefix, from, to)}
  }
  return {
    ...sheet,
    apply(view, completion, from, to) {
      let {state} = view
      let end = quote && state.sliceDoc(to, to + 1) == "'" ? to + 1 : to
      if (state.sliceDoc(end, end + 1) == "!") end++
      let text = quote?.keep ? `${quoted}'` : quoteSheetName(state, name)
      applyText(view, completion, `${text}!`, quote && !quote.keep ? quote.from : from, end)
    }
  }
}

// Not cached by the sheets alone: in Numbers each depends on the tables.
function sheetCompletions(state: EditorState, quote: OpenQuote | null): Completion[] {
  return state.facet(contextConfig).sheets.map(name => sheetCompletion(state, name, quote)).filter(c => c != null)
}

function localCompletions(state: EditorState, pos: number, array: boolean): Completion[] {
  return [...new Set(scopeNames(state, pos))].filter(label => readsAs(state, "name", label, array))
    .map(label => ({label, type: "variable", boost: LocalNameBoost}))
}

function valueCompletions(state: EditorState, pos: number): readonly Completion[] {
  let hint = argumentHintAt(state, pos)
  let params = hint?.spec?.parameters
  if (!hint || !params) return []
  return hint.parameters.flatMap(index => checked(state, params[index].values ?? noValues, false, "", (item, {config}, i) => {
    let {value, description} = typeof item == "string" ? {value: item, description: undefined} : item
    // A value the dialect cannot write is left out.
    try {
      return {label: translateFormula(`=${value}`, config).slice(1), type: "enum",
              detail: description, boost: FirstListedBoost - i}
    } catch { return null }
  }))
}

type CompletionTarget = {kind: "columns", place: SpecifierPlace, table: TableSpec | null}
  | {kind: "sheets", from: number, quote: OpenQuote | null}
  | {kind: "errors", from: number, references: boolean}
  | {kind: "names", from: number}
  | {kind: "values", from: number}
  | {kind: "anything", from: number, isCell: boolean}

// Where only a reference can stand, an error is one of a reference.
const referenceOperands = new Set(["IntersectionReference", "UnionReference", "RangeReference", "SpillReference"])

const completedTokens = new Set([...wordTokens, ...errorTokens, "SheetName", "ColumnName", "SpecialItem", "Number"])

function completionTargetAt(state: EditorState, pos: number, explicit: boolean): CompletionTarget | null {
  let tree = formulaTree(state)
  let node = tree.resolveInner(pos, -1)
  // Excel and Google Sheets offer nothing where a word goes on after the caret.
  let after = tree.resolveInner(pos, 1)
  if (completedTokens.has(after.name) && after.to > pos) return null

  let reference = enclosing(state, pos, "StructuredReference")
  let place = reference && specifierPlace(state, reference, pos)
  if (reference && place) {
    let tableName = reference.getChild("TableName")
    if (!tableName && reference.parent && isLambdaArgs(state, reference.parent)) return null
    let table = findTable(state, tableName ? state.sliceDoc(tableName.from, tableName.to) : null)
    return tableName || table ? {kind: "columns", place, table} : null
  }
  let quote = openQuoteOf(node)
  let sheet = node.name == "SheetName" || typesSheetAfterWorkbook(state, node)
  if (quote || sheet) {
    // A path without a bracketed book fills its quotes, so no sheet follows it.
    if (node.name == "File" && !/\[[^\]]*\]$/.test(state.sliceDoc(node.from, node.to))) return null
    // A sheet is written only at the end of what its quotes hold, and not as a range's first.
    if (!sheet && pos < state.doc.length && state.sliceDoc(pos, pos + 1) != "'" ||
        node.nextSibling?.name == ":") return null
    let from = sheet ? node.from : pos
    return {kind: "sheets", from, quote: quote && {from: quote.from, keep: from > quote.to}}
  }
  if (errorTokens.has(node.name))
    return {kind: "errors", from: node.from, references: referenceOperands.has(node.parent?.name ?? "")}

  if (explicit && node.name == "!") return operandMayEndAt(state, pos) ? {kind: "names", from: pos} : null
  let isWord = wordTokens.has(node.name)
  let beforeSpace = tree.resolveInner(spaceFrom(state, pos), -1)
  let startsArgument = beforeSpace.parent?.name == "ArgList" &&
    (beforeSpace.name == "(" || beforeSpace.name == "Separator") && operandMayEndAt(state, pos)
  if (!explicit && (startsArgument || node.name == "Number"))
    return {kind: "values", from: startsArgument ? pos : node.from}
  let offersUntyped = explicit && !notCompletable.has(node.name) && canStartOperand(state, pos)
  if (!isWord && !offersUntyped) return null
  let from = isWord ? node.from : pos
  let followsSheetPrefix = tree.resolveInner(from, -1).name == "!"
  if (isWord && !followsSheetPrefix && !followsOperandStart(state, from)) return null
  return followsSheetPrefix ? {kind: "names", from} : {kind: "anything", from, isCell: node.name == "Cell"}
}

function nameCompletions(state: EditorState, array: boolean): readonly Completion[] {
  return checked(state, state.facet(contextConfig).names, array, state.phrase("name"), spec =>
    readsAs(state, "name", spec.name, array) ? {
      label: spec.name,
      type: "variable",
      detail: spec.detail ?? spec.refersTo ?? state.phrase("name"),
      info: spec.description
    } : null)
}

function unique(options: readonly Completion[]): Completion[] {
  let seen = new Set<string>()
  return options.filter(option => !seen.has(foldName(option.label)) && seen.add(foldName(option.label)))
}

// Where the word typed reads as a cell, only what starts with it is offered, so that a reference is
// never replaced by a name it does not start, such as SUMX2MY2 for S22.
function startingWith(options: readonly Completion[], typed: string): Completion[] {
  return options.filter(option => foldName(option.label).startsWith(foldName(typed)))
}

function operandCompletions(state: EditorState, pos: number, {from, isCell}: {from: number, isCell: boolean},
                            options: readonly Completion[]): CompletionResult | null {
  let typed = state.sliceDoc(from, pos)
  if (typed && !wordOnly(typed, from, pos, state)) return null
  let offered = isCell ? startingWith(options, typed) : options
  return offered.length ? {from, options: offered, validFor: isCell ? undefined : lettersOnly} : null
}

// The innermost bracket around a word decides whether an array's separators end it, as the parser's
// context reads them.
function inArray(state: EditorState, pos: number): boolean {
  let node: SyntaxNode | null = formulaTree(state).resolveInner(pos, -1)
  while (node && node.name != "ArrayConstant" && node.firstChild?.name != "(") node = node.parent
  return node?.name == "ArrayConstant"
}

// Excel's arrays hold only constants.
function onlyConstantsAt(state: EditorState, pos: number): boolean {
  return !getSpreadsheetDialect(state).config.arrayExpressions && enclosing(state, pos, "ArrayConstant") != null
}

function sourceTarget(state: EditorState, pos: number, explicit: boolean): CompletionTarget | null {
  return !state.readOnly && isFormula(state) ? completionTargetAt(state, pos, explicit) : null
}

function shorterFirst(a: Completion, b: Completion) {
  return a.label.length - b.label.length || a.label.localeCompare(b.label)
}

// Where the dialect completes only what starts with the typed text, the shorter first, the result
// orders its options itself, and is asked for again as the text changes, through `update` or, from
// a host's source, anew, since autocompletion would match a kept list fuzzily.
function prefixed(result: CompletionResult, state: EditorState, pos: number,
                  update?: CompletionResult["update"]): CompletionResult {
  if (!behavior(state).completesPrefix || result.filter === false) return result
  let typed = state.sliceDoc(result.from, result.to ?? pos)
  let options = startingWith(result.options, typed).sort((a, b) => (b.boost || 0) - (a.boost || 0) || shorterFirst(a, b))
  return {...result, options, filter: false, getMatch: result.getMatch ?? (() => [0, typed.length]),
          validFor: undefined, map: undefined, update}
}

// A source that completes the targets. Where validFor stops holding, as when a word becomes a cell,
// `update` answers at once, so the list is never pending when Tab or Enter arrives.
export function formulaCompletionSource(): CompletionSource {
  let source = (state: EditorState, pos: number, explicit: boolean): CompletionResult | null => {
    let target = sourceTarget(state, pos, explicit)
    let result = target && complete(state, pos, target)
    let update: CompletionResult["update"] = (_current, _from, _to, next) => source(next.state, next.pos, explicit)
    return result && prefixed({...result, update}, state, pos, update)
  }
  return context => source(context.state, context.pos, context.explicit)
}

function constantCompletions(state: EditorState, names: readonly string[]): Completion[] {
  let {config} = getSpreadsheetDialect(state)
  return names.map(name => ({label: translateName(name, config), type: "constant"}))
}

function booleans(state: EditorState): Completion[] {
  return constantCompletions(state, getSpreadsheetDialect(state).config.booleans)
}

function complete(state: EditorState, pos: number, target: CompletionTarget): CompletionResult | null {
  switch (target.kind) {
    case "columns":
      return getSpreadsheetDialect(state).config.tablePrefixes ? null
        : columnCompletions(state, target.table, target.place)
    case "sheets":
      return {from: target.from, validFor: target.quote ? /^(?:[^']|'')*$/ : wordOnly,
              options: sheetCompletions(state, target.quote)}
    case "names":
      return {from: target.from, options: nameCompletions(state, inArray(state, pos)), validFor: wordOnly}
    case "errors": {
      let {config} = getSpreadsheetDialect(state)
      let options = constantCompletions(state, [...target.references ? [] : config.errors, ...config.refErrors])
      return {from: target.from, options, validFor: errorValue}
    }
    case "values": {
      let options = valueCompletions(state, pos)
      return options.length ? {from: target.from, options, validFor: /^\d*$/} : null
    }
    case "anything": {
      let values = unique([...valueCompletions(state, pos), ...booleans(state)])
      if (onlyConstantsAt(state, pos)) return operandCompletions(state, pos, target, values)
      let array = inArray(state, pos)
      return operandCompletions(state, pos, target, [
        ...functionCompletions(state, array),
        ...unique([
          ...localCompletions(state, target.from, array),
          ...nameCompletions(state, array),
          ...sheetCompletions(state, null),
          ...tableCompletions(state, array)
        ]),
        ...values
      ])
    }
  }
}

/// Wraps a completion source so that it runs only where an operand
/// can go.
export function ifOperand(source: CompletionSource): CompletionSource {
  return context => {
    let {state, pos} = context
    let target = sourceTarget(state, pos, context.explicit)
    if (!target || target.kind != "anything" && target.kind != "names" || onlyConstantsAt(state, pos)) return null
    let inCell = target.kind == "anything" && target.isCell
    // In a cell, without validFor and update, the list is asked for again as the word changes.
    let answer = (result: CompletionResult | null): CompletionResult | null => {
      if (!result || !inCell) return result && prefixed(result, state, pos)
      let options = startingWith(result.options, state.sliceDoc(result.from, pos))
      return options.length ? prefixed({...result, options, validFor: undefined, update: undefined}, state, pos) : null
    }
    let result = source(context)
    return result && "then" in result ? result.then(answer) : answer(result)
  }
}

// An error value, or one being typed, as `#N/`, in the characters the parser reads in one.
const errorValue = /^#(?:[\w.$\\/]|[^\0-\xa0\s])*[!?]?$/

// `[1]` reads as a column of the formula's table until the `!` after its sheet is typed, so a word
// after it, which the parser cannot place, is that sheet.
function typesSheetAfterWorkbook(state: EditorState, node: SyntaxNode): boolean {
  let workbook = node.parent?.type.isError ? node.parent.prevSibling : null
  return node.name == "Name" && workbook?.name == "StructuredReference" && workbook.to == node.from &&
    !workbook.getChild("TableName") && getSpreadsheetDialect(state).config.externalReferences
}
