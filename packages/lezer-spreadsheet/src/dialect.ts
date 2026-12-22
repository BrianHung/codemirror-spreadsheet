import {canSeparate, foldName} from "./characters"

/// What differs between spreadsheets, and between locales of one.
/// Spread an existing dialect and change what you need. It may gain
/// fields in a minor version, so type your own dialects as
/// [`FormulaConfig`](#lezer-spreadsheet.FormulaConfig).
export interface Dialect {
  /// The decimal point in numbers.
  decimalSeparator: "." | ","
  /// The separator between a call's arguments.
  argumentSeparator: string
  /// The separator between the rows of an array, such as `;` in
  /// `{1,2;3,4}`.
  arrayRowSeparator: string
  /// The separator between the items of an array row, such as `,` in
  /// `{1,2;3,4}`. It may be a character that names have, such as `\`.
  arrayColumnSeparator: string

  /// The boolean constants.
  booleans: readonly string[]
  /// The error constants, such as `#N/A`.
  errors: readonly string[]
  /// Errors that stand where a reference was deleted, such as
  /// `#REF!`, and read as references.
  refErrors: readonly string[]
  /// Functions that return a reference, so that `INDEX(...):B2` is a
  /// range.
  refFunctions: readonly string[]
  /// The spreadsheet's function names, or null to take any name as
  /// one. A call of another name parses as `UserFunction`.
  builtInFunctions: readonly string[] | null
  /// Function, boolean, error and special item names in this locale,
  /// by their English names. The name lists stay in English. A
  /// dialect reads both a name and its translation.
  translations: Readonly<Record<string, string>>

  /// The number of rows a sheet has.
  maxRows: number
  /// The number of columns a sheet has.
  maxColumns: number

  /// Whether a range may leave one end open, as `A2:A` does in Google
  /// Sheets.
  openRanges: boolean
  /// Whether the dialect has Excel's operators on references: the
  /// space that intersects, as in `A1:B2 B1:C3`, the comma that joins
  /// in `(A1, B2)`, `#` after a spilling cell, `@` before a
  /// reference, and the dots that trim a range, as in `A1.:.B9`.
  referenceOperators: boolean
  /// Whether a reference may span sheets, as `Sheet1:Sheet3!A1` does.
  sheetRanges: boolean
  /// Whether `.` reads a field of a cell's value, as in `A1.Price`.
  fieldAccess: boolean
  /// Whether a formula may be braced as an array formula, as
  /// `{=SUM(A1:A3*B1:B3)}` is.
  arrayFormulas: boolean
  /// Whether a reference may name another workbook, as in
  /// `[Book.xlsx]Sheet1!A1`.
  externalReferences: boolean
  /// Whether brackets may stand without a table name, for the
  /// formula's own table, as in `[@Column]`.
  tableShorthand: boolean
  /// Whether a `LAMBDA` parameter may be bracketed as optional, as
  /// `[y]` is in `LAMBDA(x, [y], x)`.
  optionalParameters: boolean
  /// Whether braces may hold any expression, as in Google Sheets,
  /// rather than only constants.
  arrayExpressions: boolean
  /// Whether `;` also separates arguments.
  semicolonArguments: boolean
  /// Whether a reference names its table before its cells, as in
  /// `Sheet 2::Table 1::B2`, rather than its columns after, as in
  /// `Orders[Sales]`. Such a reference writes its sheet before the
  /// table rather than before a `!`, and a whole column by its
  /// letters alone, such as `B`.
  tablePrefixes: boolean
}

/// A dialect whose fields default to
/// [`defaultDialect`](#lezer-spreadsheet.defaultDialect)'s, with the
/// grammar's top rule and reference style. A field that is undefined
/// or null takes the default. Replace the read-only name lists and
/// translation map as a whole. A config is read once, so don't
/// change it after use; make a new one.
export interface FormulaConfig extends Partial<Dialect> {
  /// Functions your app defines or knows, by their English names. A
  /// call of one is never an unknown function. Where
  /// `builtInFunctions` is null or left out, those not `userDefined`,
  /// if any, are the built-in ones. Where it is given, it alone decides
  /// which calls parse as `UserFunction`. Defaults to none.
  functions?: readonly {name: string, userDefined?: boolean}[]
  /// The grammar's top rule. `"Formula"` reads all text as a formula,
  /// with or without its `=`. Defaults to `"CellContent"`, which
  /// reads text that does not start like a formula as `Text`.
  top?: "CellContent" | "Formula"
  /// How cells are written. Defaults to `"A1"`.
  referenceStyle?: "A1" | "R1C1"
}

/// A cell, its row and column counted from zero.
export interface CellPosition {
  /// The row.
  row: number
  /// The column.
  column: number
}

/// How cells are written: a reference style, the grid's size, whether
/// a whole column is written alone, as references with table prefixes
/// write it, and the origin of R1C1 references.
export interface ReferenceNotation
  extends Pick<FormulaConfig, "referenceStyle" | "maxRows" | "maxColumns" | "tablePrefixes"> {
  /// The cell relative R1C1 references count from. Defaults to A1.
  origin?: CellPosition
}

const separators = ["argumentSeparator", "arrayRowSeparator", "arrayColumnSeparator"] as const
const gridSizes = ["maxRows", "maxColumns"] as const

/// Fills in the fields `config` leaves out, or gives as undefined or
/// null, from `base`, as
/// [`parserConfig`](#lezer-spreadsheet.parserConfig) does. Throws a
/// `RangeError` for separators that clash, translations that read
/// alike, or a grid size that isn't a positive whole number or
/// `Infinity`.
export function resolveDialect(config: FormulaConfig, base: Dialect = defaultDialect): Dialect {
  let given = Object.entries(config)
    .filter(([name, value]) => value != null && Object.prototype.hasOwnProperty.call(base, name))
  let dialect: Dialect = {...base, ...Object.fromEntries(given)}
  let {functions} = config
  if (config.builtInFunctions == null && functions?.some(fn => !fn.userDefined))
    dialect.builtInFunctions = functions.filter(fn => !fn.userDefined).map(fn => fn.name)
  if (dialect.decimalSeparator != "." && dialect.decimalSeparator != ",")
    throw new RangeError(`decimalSeparator '${dialect.decimalSeparator}' must be '.' or ','`)
  for (let name of separators) {
    let value = dialect[name]
    if (value.length != 1) throw new RangeError(`${name} '${value}' must be one character`)
    if (!canSeparate(value.charCodeAt(0))) throw new RangeError(`${name} '${value}' can't separate`)
    if (value == dialect.decimalSeparator)
      throw new RangeError(`${name} '${value}' must differ from decimalSeparator`)
  }
  for (let name of gridSizes) {
    let value = dialect[name]
    if (!(Number.isInteger(value) && value > 0 || value == Infinity))
      throw new RangeError(`${name} ${value} must be a positive whole number or Infinity`)
  }
  if (dialect.arrayRowSeparator == dialect.arrayColumnSeparator)
    throw new RangeError(
      `arrayColumnSeparator '${dialect.arrayColumnSeparator}' must differ from arrayRowSeparator`)
  checkTranslations(dialect)
  return dialect
}

// A translation that reads as another English name, or as another translation, would read back as
// the wrong name.
function checkTranslations(dialect: Dialect) {
  let {translations} = dialect, seen = new Set<string>()
  let english = new Set([dialect.booleans, dialect.errors, dialect.refErrors, dialect.refFunctions,
                         dialect.builtInFunctions ?? [], specialItems, Object.keys(translations)].flat().map(foldName))
  for (let name in translations) {
    let local = foldName(translations[name])
    if (seen.has(local)) throw new RangeError(`Duplicate translation '${translations[name]}'`)
    if (local != foldName(name) && english.has(local))
      throw new RangeError(`Translation '${translations[name]}' of '${name}' is another English name`)
    seen.add(local)
  }
}

// The character codes that end a name in the dialect's formulas or, with `array`, between an
// array's braces.
export function nameSeparators(dialect: Dialect, array: boolean): readonly number[] {
  let {argumentSeparator, arrayColumnSeparator, arrayRowSeparator} = dialect
  let separators = array ? [argumentSeparator, arrayColumnSeparator, arrayRowSeparator] : [argumentSeparator]
  return separators.map(separator => separator.charCodeAt(0))
}

/// The prefix an .xlsx file writes before newer functions, as
/// `_xlfn.` in `_xlfn.XLOOKUP`.
/// @hide
export const newFunctionPrefix: RegExp = /^(?:_xlfn\.|_xlws\.)*/i

/// The special items of a structured reference, such as `#Headers` in
/// `Orders[[#Headers],[Sales]]`.
/// @hide
export const specialItems: readonly string[] = ["#All", "#Data", "#Headers", "#Totals", "#This Row"]

/// Translates a function, boolean, error or special item name from
/// English into a dialect's language, or with `toEnglish` back.
/// @hide
export type Translator = (name: string, toEnglish?: boolean) => string

const translators = new WeakMap<Readonly<Record<string, string>>, Translator>()

const noTranslations: Readonly<Record<string, string>> = {}

/// The `Translator` of a dialect's
/// `translations`, kept for each translations object. Into English,
/// it drops `newFunctionPrefix`.
/// @hide
export function translator(dialect: FormulaConfig): Translator {
  let names = dialect.translations ?? noTranslations, found = translators.get(names)
  if (found) return found
  let local = new Map<string, string>(), english = new Map<string, string>()
  for (let name in names) {
    local.set(foldName(name), names[name])
    english.set(foldName(names[name]), name)
  }
  found = (name, toEnglish = false) => {
    if (toEnglish) name = name.replace(newFunctionPrefix, "")
    return (toEnglish ? english : local).get(foldName(name)) ?? name
  }
  translators.set(names, found)
  return found
}

/// A name in English as `translate` reads it, folded with `foldName`,
/// as functions are looked up.
/// @hide
export function englishName(name: string, translate: Translator): string {
  return foldName(translate(name, true))
}

/// The names of a list in English and as `translate` writes them,
/// folded with `foldName`.
/// @hide
export function spellings(list: readonly string[], translate: Translator): Set<string> {
  return new Set(list.flatMap(name => [name, translate(name), translate(name, true)].map(foldName)))
}

const sharedErrors = ["#NULL!", "#DIV/0!", "#VALUE!", "#NAME?", "#NUM!", "#N/A"]
const excelErrors = [...sharedErrors, "#GETTING_DATA", "#SPILL!", "#CALC!", "#FIELD!", "#BLOCKED!",
                     "#CONNECT!", "#BUSY!", "#UNKNOWN!"]
const googleSheetsErrors = [...sharedErrors, "#ERROR!"]

/// A dialect that reads what Excel or Google Sheets writes, on
/// Excel's grid.
export const defaultDialect: Dialect = {
  decimalSeparator: ".",
  argumentSeparator: ",",
  arrayRowSeparator: ";",
  arrayColumnSeparator: ",",
  booleans: ["TRUE", "FALSE"],
  errors: [...new Set([...excelErrors, ...googleSheetsErrors])],
  refErrors: ["#REF!"],
  refFunctions: ["INDEX", "OFFSET", "INDIRECT", "IF", "CHOOSE", "IFS", "SWITCH", "XLOOKUP"],
  builtInFunctions: null,
  translations: {},
  maxRows: 1048576,
  maxColumns: 16384,
  openRanges: true,
  referenceOperators: true,
  sheetRanges: true,
  fieldAccess: true,
  arrayFormulas: true,
  externalReferences: true,
  tableShorthand: true,
  optionalParameters: true,
  arrayExpressions: true,
  semicolonArguments: true,
  tablePrefixes: false
}

/// The dialect of Excel.
export const excelDialect: Dialect = {
  ...defaultDialect,
  errors: excelErrors,
  openRanges: false,
  arrayExpressions: false,
  semicolonArguments: false
}

/// The dialect of Google Sheets.
export const googleSheetsDialect: Dialect = {
  ...defaultDialect,
  errors: googleSheetsErrors,
  referenceOperators: false,
  sheetRanges: false,
  fieldAccess: false,
  arrayFormulas: false,
  externalReferences: false,
  tableShorthand: false,
  optionalParameters: false,
  maxRows: 10000000,
  maxColumns: 18278
}

/// The dialect of Numbers.
export const numbersDialect: Dialect = {
  ...defaultDialect,
  referenceOperators: false,
  sheetRanges: false,
  fieldAccess: false,
  arrayFormulas: false,
  externalReferences: false,
  tableShorthand: false,
  optionalParameters: false,
  semicolonArguments: false,
  tablePrefixes: true,
  maxRows: 1000000,
  maxColumns: 1000
}

/// The separators of a comma-decimal locale, to spread over a
/// dialect.
export const commaDecimalSeparators:
  Pick<Dialect, "decimalSeparator" | "argumentSeparator" | "arrayRowSeparator" | "arrayColumnSeparator"> = {
  decimalSeparator: ",",
  argumentSeparator: ";",
  arrayRowSeparator: ";",
  arrayColumnSeparator: "\\"
}

/// The translations and separators of English, to spread over a
/// dialect.
/// @hide
export const englishLocale: Pick<Dialect, "translations" | "decimalSeparator" | "argumentSeparator" |
                                          "arrayRowSeparator" | "arrayColumnSeparator"> = {
  translations: {},
  decimalSeparator: ".",
  argumentSeparator: ",",
  arrayRowSeparator: ";",
  arrayColumnSeparator: ","
}
