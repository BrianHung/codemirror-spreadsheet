import { MAX_COLUMNS, MAX_ROWS } from "./reference";

/** What differs between spreadsheets, and between locales of one. */
export interface Dialect {
  /** The decimal point in numbers. */
  decimalSeparator: "." | ",";
  /** Between a call's arguments. */
  argumentSeparator: string;
  /** Between the rows of an array, as `;` in `{1,2;3,4}`. */
  arrayRowSeparator: string;
  /** Between the items of an array row, as `,` in `{1,2;3,4}`. */
  arrayColumnSeparator: string;
  /** The boolean constants. */
  booleans: readonly string[];
  /** The error constants, such as `#N/A`. */
  errors: readonly string[];
  /** Errors that stand where a reference was deleted, such as `#REF!`, and read as references. */
  refErrors: readonly string[];
  /** Functions that return a reference, so that `INDEX(...):B2` is a range. */
  refFunctions: readonly string[];
  /** The functions the spreadsheet has, so that `Price (A1)` with a space is a call only for them; null takes any name before `(` as a call. */
  builtInFunctions: readonly string[] | null;
  /** Whether a range may leave one end open, as `A2:A` does in Google Sheets. */
  openRanges: boolean;
  /** Whether a space intersects references and a parenthesized list unites them, as in Excel. */
  referenceOperators: boolean;
  /** Whether a reference may name another workbook, as `[Book.xlsx]Sheet1!A1`. */
  externalReferences: boolean;
  /** Whether `[@Column]` and `[Column]` refer to a column of the formula's own table. */
  tableShorthand: boolean;
  /** Whether braces may hold any expression, as in Google Sheets, rather than only constants. */
  arrayExpressions: boolean;
  /** Whether `%` may follow `%`. */
  repeatedPercent: boolean;
  /** Whether names may contain symbols other than letters and ASCII. */
  symbolNames: boolean;
  /** The rows a sheet has. */
  maxRows: number;
  /** The columns a sheet has. */
  maxColumns: number;
  /** Whether `;` also separates arguments, as Google Sheets accepts. */
  semicolonArguments: boolean;
  /** Function names in this locale, by their English names. */
  translations: Readonly<Record<string, string>>;
}

/** A dialect, and how formulas are recognized and references written. */
export interface ParserConfig extends Partial<Dialect> {
  /** Which text is a formula: all of it, text that starts like one (`=`, `+`, `-`, `@` or `{=`), or what the function accepts. A function reads the whole text on every parse, so the tree is never reused. */
  formula?: ("always" | "auto" | ((text: string) => boolean)) | undefined;
  /** How cells are written. */
  referenceStyle?: "A1" | "R1C1" | undefined;
}

export function dialectOf(config: Partial<Dialect>): Dialect {
  const given = Object.entries(config).filter(([, value]) => value !== undefined);
  return { ...defaultDialect, ...Object.fromEntries(given) };
}

// What a .xlsx file writes before newer functions: _xlfn.XLOOKUP, _xlfn._xlws.FILTER.
export const newFunctionPrefix = /^(?:_xlfn\.|_xlws\.)+/i;

export const startsLikeFormula = (text: string): boolean => /^(?:[=+\-@]|\{[ \t\n\r\u00a0]*=)/.test(text);

const sharedErrors = ["#NULL!", "#DIV/0!", "#VALUE!", "#NAME?", "#NUM!", "#N/A"];
const excelErrors = [...sharedErrors, "#GETTING_DATA", "#SPILL!", "#CALC!", "#FIELD!", "#BLOCKED!", "#CONNECT!", "#BUSY!", "#UNKNOWN!"];
const googleSheetsErrors = [...sharedErrors, "#ERROR!"];

export const defaultDialect: Dialect = {
  decimalSeparator: ".",
  argumentSeparator: ",",
  arrayRowSeparator: ";",
  arrayColumnSeparator: ",",
  booleans: ["TRUE", "FALSE"],
  errors: [...new Set([...excelErrors, ...googleSheetsErrors]), "#CYCLE!", "#LIC!"],
  refErrors: ["#REF!"],
  refFunctions: ["INDEX", "OFFSET", "INDIRECT", "IF", "CHOOSE", "IFS", "SWITCH", "XLOOKUP"],
  builtInFunctions: null,
  openRanges: true,
  referenceOperators: true,
  externalReferences: true,
  tableShorthand: true,
  arrayExpressions: true,
  repeatedPercent: true,
  symbolNames: true,
  maxRows: MAX_ROWS,
  maxColumns: MAX_COLUMNS,
  semicolonArguments: false,
  translations: {},
};

export const excelDialect: Dialect = {
  ...defaultDialect,
  errors: excelErrors,
  openRanges: false,
  arrayExpressions: false,
};

export const googleSheetsDialect: Dialect = {
  ...defaultDialect,
  errors: googleSheetsErrors,
  referenceOperators: false,
  externalReferences: false,
  tableShorthand: false,
  repeatedPercent: false,
  symbolNames: false,
  maxRows: 10000000,
  maxColumns: 18278,
  semicolonArguments: true,
};

export const commaDecimalDialect: Pick<Dialect, "decimalSeparator" | "argumentSeparator" | "arrayRowSeparator" | "arrayColumnSeparator"> = {
  decimalSeparator: ",",
  argumentSeparator: ";",
  arrayRowSeparator: ";",
  arrayColumnSeparator: "\\",
};
