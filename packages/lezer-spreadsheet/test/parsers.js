import {commaDecimalSeparators, excelDialect, googleSheetsDialect, numbersDialect, parser,
        parserConfig} from "../dist/index.js"

export function formulas(config) {
  return parser.configure(parserConfig({...config, top: "Formula"}))
}

// The dialects of the files in `test/dialects`, which differ in more than the grammar's switches
// that a test header sets.
export const fileDialects = {
  "google-sheets": googleSheetsDialect,
  excel: excelDialect,
  numbers: numbersDialect,
  "comma-decimal": commaDecimalSeparators,
  // A locale that separates array items with `.`, a character names have.
  "dot-array": {decimalSeparator: ",", argumentSeparator: ";", arrayColumnSeparator: ".",
                arrayRowSeparator: ";"},
  names: {translations: {TRUE: "VERDADEIRO", FALSE: "FALSO"},
          builtInFunctions: ["SUM", "SE", "FILTER", "TARİH"], refFunctions: ["MYREF", "XLOOKUP"],
          referenceOperators: false},
  r1c1: {referenceStyle: "R1C1"}
}

// The tree as the test files write it: named nodes only, with `⚠` for errors.
export function printTree(tree) {
  let cursor = tree.cursor()
  let walk = () => {
    let name = cursor.type.isError ? "⚠" : cursor.name
    let show = cursor.type.isError || /^\w+$/.test(name)
    let children = []
    if (cursor.firstChild()) {
      do {
        let child = walk()
        if (child) children.push(child)
      } while (cursor.nextSibling())
      cursor.parent()
    }
    if (!show) return children.join(",")
    return children.length ? `${name}(${children.join(",")})` : name
  }
  return walk()
}
