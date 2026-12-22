import {strFromU8, unzipSync} from "fflate"
import {CheckOptions, check, checker, Problem} from "./check"

/// A cell whose formula has problems.
export interface CellProblems {
  /// The sheet's name.
  sheet: string
  /// The cell, such as `B2`.
  cell: string
  /// The formula, as the file stores it.
  formula: string
  /// Its problems.
  problems: readonly Problem[]
}

const entities: Readonly<Record<string, string>> = {amp: "&", lt: "<", gt: ">", quot: '"', apos: "'"}

function decode(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, name: string) => {
    if (name[0] != "#") return entities[name] ?? all
    let code = name[1] == "x" || name[1] == "X" ? parseInt(name.slice(2), 16) : +name.slice(1)
    return code <= 0x10ffff ? String.fromCodePoint(code) : all
  })
}

function attribute(attributes: string, name: string): string | null {
  let found = new RegExp(`\\b${name}\\s*=\\s*(["'])(.*?)\\1`).exec(attributes)
  return found && decode(found[2])
}

// Each sheet's name and its file, by the workbook's relationships.
function sheets(files: Readonly<Record<string, Uint8Array>>): {name: string, file: string}[] {
  let rels = new Map<string, string>()
  for (let [, attrs] of strFromU8(files["xl/_rels/workbook.xml.rels"]).matchAll(/<Relationship\b([^>]*)>/g)) {
    let id = attribute(attrs, "Id"), target = attribute(attrs, "Target")
    if (id && target) rels.set(id, target[0] == "/" ? target.slice(1) : `xl/${target}`)
  }
  return [...strFromU8(files["xl/workbook.xml"]).matchAll(/<(?:\w+:)?sheet\b([^>]*)>/g)].flatMap(([, attrs]) => {
    let name = attribute(attrs, "name"), file = rels.get(attribute(attrs, "r:id") ?? "")
    return name != null && file ? [{name, file}] : []
  })
}

function definedNames(workbook: string): string[] {
  return [...workbook.matchAll(/<(?:\w+:)?definedName\b([^>]*)>/g)].flatMap(([, attrs]) => attribute(attrs, "name") ?? [])
}

/// Options for
/// [`checkWorkbook`](#spreadsheet-formula-check.checkWorkbook).
export interface WorkbookOptions {
  /// The app the file is for. Defaults to `"excel"`.
  app?: CheckOptions["app"]
}

/// Checks the formulas of an .xlsx file for an app, Excel unless
/// `app` gives another, and lists the cells with problems. A shared
/// formula is checked once, in the cell that writes it, and the
/// workbook's defined names count as functions, since they may hold a
/// `LAMBDA`. Throws for a file that isn't an .xlsx file, or a
/// `RangeError` for an unknown app.
export function checkWorkbook(bytes: Uint8Array, options: WorkbookOptions = {}): CellProblems[] {
  let files = unzipSync(bytes, {filter: file => /^xl\/(_rels\/)?workbook\.xml(\.rels)?$|^xl\/worksheets\//.test(file.name)})
  if (!files["xl/workbook.xml"] || !files["xl/_rels/workbook.xml.rels"]) throw new Error("Not an .xlsx file")
  let functions = definedNames(strFromU8(files["xl/workbook.xml"])).map(name => ({name, userDefined: true}))
  let xlsx = checker({app: options.app, format: "xlsx", dialect: {functions}})
  let found: CellProblems[] = []
  for (let {name, file} of sheets(files)) {
    if (!files[file]) continue
    let cells = strFromU8(files[file]).matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)
    for (let [, attrs, content] of cells) {
      let f = content && /<(?:\w+:)?f\b[^>]*>([\s\S]*?)<\/(?:\w+:)?f>/.exec(content)
      if (!f || !f[1]) continue
      let formula = decode(f[1]), problems = check(formula, xlsx)
      if (problems.length) found.push({sheet: name, cell: attribute(attrs, "r") ?? "", formula, problems})
    }
  }
  return found
}
