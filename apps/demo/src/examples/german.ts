import { setDiagnostics } from "@codemirror/lint";
import type { EditorView } from "@codemirror/view";
import { lintFormula, SpreadsheetDialect, translateFormula } from "codemirror-spreadsheet";
import { commaDecimalSeparators } from "lezer-spreadsheet";

export const german = SpreadsheetDialect.define({
  ...commaDecimalSeparators,
  translations: { SUM: "SUMME", IF: "WENN", TRUE: "WAHR", FALSE: "FALSCH" },
});

// Null when the formula can't be written, as for the decimal point in `=SUMME(1.5)`.
function translate(text: string, toEnglish: boolean): string | null {
  try {
    return translateFormula(text, german.config, { toEnglish });
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

// The workbook stores English. A cell shows its formula in German.
export const shownText = (stored: string) => translate(stored, false) ?? stored;

// Commit stores this, or returns `refuse(view)` when it is null.
export const storedText = (entered: string) => translate(entered, true);

// Keeps the entry open and marks the problems the editor's linter leaves to the commit.
export function refuse(view: EditorView): false {
  const text = view.state.doc.toString();
  const problems = lintFormula(german.language.parser.parse(text), text, german.config);
  const marks = problems.length ? problems : [{ from: 0, to: text.length, phrase: "Can't be written in English", argument: null }];
  const diagnostics = marks.map(({ from, to, phrase, argument }) => ({
    from,
    to,
    severity: "error" as const,
    message: view.state.phrase(phrase, argument),
  }));
  view.dispatch(setDiagnostics(view.state, diagnostics));
  return false;
}
