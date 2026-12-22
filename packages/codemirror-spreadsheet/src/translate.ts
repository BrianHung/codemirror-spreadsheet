import {Tree} from "@lezer/common"
import {englishLocale, FormulaConfig, foldName, newFunctionPrefix, resolveDialect, Translator,
        translator} from "lezer-spreadsheet"
import {configuredParser} from "./dialect"
import {callees} from "./syntax"

const nameTokens = new Set([...callees, "Boolean", "Error", "RefError", "SpecialItem"])

const outlineNames = new Map([["RefFunction", "Function"], ["UserFunction", "Function"],
                              ["RefFunctionCall", "FunctionCall"]])

function english(word: string, translate: Translator): [string, string] {
  let name = word.replace(newFunctionPrefix, "")
  return [word.slice(0, word.length - name.length), translate(name, true)]
}

// The formula's shape, with each name in English.
function outline(tree: Tree, text: string, translate: Translator): string {
  let shape = ""
  tree.iterate({
    enter(node) {
      if (node.type.isTop) return
      let name = nameTokens.has(node.name) ? ` ${foldName(english(text.slice(node.from, node.to), translate)[1])}` : ""
      shape += `${node.type.isError ? "⚠" : outlineNames.get(node.name) ?? node.name}${name}(`
    },
    leave(node) {
      if (!node.type.isTop) shape += ")"
    }
  })
  return shape
}

const inEnglish = new WeakMap<FormulaConfig, FormulaConfig>()

function englishOf(dialect: FormulaConfig): FormulaConfig {
  let found = inEnglish.get(dialect)
  if (!found) inEnglish.set(dialect, found = {...dialect, ...englishLocale})
  return found
}

/// Rewrites a formula from English into the dialect's locale: its
/// names, separators and decimal commas. Throws a `RangeError` when
/// the result would read as another formula, as `=SUM(1)+SOMA(2)`
/// does in Portuguese. The dialect is read once, so pass a new object
/// to change it.
export function translateFormula(text: string, dialect: FormulaConfig, options: {
  /// Translate from the dialect's locale into English instead.
  /// Defaults to false.
  toEnglish?: boolean
} = {}): string {
  let [from, to] = options.toEnglish ? [dialect, englishOf(dialect)] : [englishOf(dialect), dialect]
  let source = resolveDialect(from), target = resolveDialect(to)
  let fromSource = translator(source), toTarget = translator(target)
  let refused = () => new RangeError(`Formula '${text}' can't be written in the target locale`)
  let out = "", at = 0
  let replace = (node: {from: number, to: number}, insert: string) => {
    out += text.slice(at, node.from) + insert
    at = node.to
  }
  let tree = configuredParser(from).parse(text)
  tree.iterate({
    enter(node) {
      let word = text.slice(node.from, node.to)
      if (nameTokens.has(node.name)) {
        let [prefix, name] = english(word, fromSource)
        return replace(node, prefix + toTarget(name))
      }
      switch (node.name) {
        case "Number":
          if (source.decimalSeparator != target.decimalSeparator && word.includes(target.decimalSeparator))
            throw refused()
          return replace(node, word.replace(source.decimalSeparator, target.decimalSeparator))
        case "Separator":
          return replace(node, node.node.parent?.name == "ArrayConstant"
            ? target.arrayColumnSeparator : target.argumentSeparator)
        case "RowSeparator":
          return replace(node, target.arrayRowSeparator)
      }
    }
  })
  let result = out + text.slice(at)
  if (outline(configuredParser(to).parse(result), result, toTarget) != outline(tree, text, fromSource)) throw refused()
  return result
}

/// Translates a function, boolean, error or special item name from
/// English into the dialect's language.
export function translateName(name: string, dialect: FormulaConfig, options: {
  /// Translate back into English instead, dropping the prefix an
  /// .xlsx file writes before newer functions, such as `_xlfn.`.
  /// Defaults to false.
  toEnglish?: boolean
} = {}): string {
  return translator(dialect)(name, options.toEnglish)
}
