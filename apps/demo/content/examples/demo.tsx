"use client";

import { autocompletion } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { syntaxHighlighting } from "@codemirror/language";
import { Compartment, type Extension, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { signatureFromTree, signatureHelp } from "codemirror-parameter-hints";
import {
  entryHistoryKeymap,
  Excel,
  excelKeymap,
  type FunctionSpec,
  GoogleSheets,
  ifOperand,
  pointing,
  referenceHighlighting,
  SpreadsheetDialect,
  spreadsheet,
  spreadsheetLanguage,
  translateFormula,
} from "codemirror-spreadsheet";
import { commaDecimalSeparators } from "lezer-spreadsheet";
import * as React from "react";
import { SheetPreview } from "@/components/sheet-preview";
import { ironcalc, type Workbook } from "@/engines";
import docs from "@/examples/functions.json";
import { lint } from "@/examples/lint";
import { FormulaEditor } from "@/examples/react-editor";
import { theme } from "@/examples/theme";
import { lookups } from "@/examples/values";
import { CELL_PADDING, MARKER_WIDTH } from "@/grid-metrics";
import { highlight } from "@/highlight";
import { mountSheet } from "@/sheet";

const workbook: Workbook = {
  sheets: {
    Sheet1: [
      ["Item", "Sales", "Cost", "Units", "Profit"],
      ["Tea", 120, 80, 12, "=B2-C2"],
      ["Coffee", 340, 210, 30, "=B3-C3"],
      ["Cocoa", 95, 60, 8, "=B4-C4"],
      ["Total", "=SUM(B2:B4)", "=SUM(C2:C4)", "=SUM(D2:D4)", "=SUM(E2:E4)"],
    ],
  },
};

const engines = {
  ironcalc,
  hyperformula:
    process.env.NODE_ENV === "development" ? async (book: Workbook) => (await import("@/hyperformula-demo")).hyperformula(book) : null,
};
const ROWS = 8;

/** The formula bar on a grid, with the in-cell editor, over a workbook in `engine`. */
export function EngineDemo({ engine }: { engine: keyof typeof engines }) {
  const preview = React.useRef<HTMLDivElement>(null);
  const [status, setStatus] = React.useState<string | null>(null);

  React.useEffect(() => {
    let current = true;
    let destroy = () => {};
    const load = engines[engine];
    if (!load) return;
    load(workbook).then(
      (loaded) => {
        if (!current) return loaded.destroy();
        destroy = mountSheet(preview.current!, loaded, { rows: ROWS, columns: 6, active: { row: 1, column: 5 } }).destroy;
        setStatus(null);
      },
      (error) => current && setStatus(`The engine did not load: ${error}`),
    );
    return () => {
      current = false;
      destroy();
    };
  }, [engine]);

  if (!engines[engine]) return null;
  return (
    <section id={`${engine}-demo`} aria-label="Live example" className="overflow-hidden rounded-xl border border-border">
      <SheetPreview ref={preview} rows={ROWS}>
        {status ? <p className="m-0 font-mono text-xs">{status}</p> : null}
      </SheetPreview>
    </section>
  );
}

const editing: Extension = [
  history(),
  keymap.of([...defaultKeymap, ...historyKeymap]),
  signatureHelp({ delay: 0 }),
  autocompletion({ icons: false, activateOnTypingDelay: 0, interactionDelay: 0 }),
];

/** A formula bar without a grid, whose editor `extensions` make, showing `doc`. */
function FormulaBar({
  doc,
  extensions,
  onChange,
  view: shown,
  children,
}: {
  doc: string;
  extensions: Extension;
  onChange?: (formula: string) => void;
  view?: React.RefObject<EditorView | null>;
  children?: React.ReactNode;
}) {
  const parent = React.useRef<HTMLDivElement>(null);
  const changed = React.useRef(onChange);
  changed.current = onChange;

  React.useEffect(() => {
    const view = new EditorView({
      doc,
      parent: parent.current!,
      extensions: [
        extensions,
        EditorView.contentAttributes.of({ "aria-label": "Formula" }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) changed.current?.(update.state.doc.toString());
        }),
      ],
    });
    changed.current?.(doc);
    if (shown) shown.current = view;
    return () => view.destroy();
  }, [doc, extensions, shown]);

  return (
    <section
      aria-label="Live example"
      className="flex flex-col gap-3 overflow-hidden rounded-xl border border-border p-4 sm:p-7"
      style={{ "--marker-width": `${MARKER_WIDTH}px`, "--cell-padding": `${CELL_PADDING}px` } as React.CSSProperties}
    >
      <div className="flex items-center rounded-lg border border-border bg-background focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30">
        <span className="fx" aria-hidden="true">
          fx
        </span>
        <div ref={parent} className="editor min-w-0 flex-1 border-l border-border" />
      </div>
      {children}
    </section>
  );
}

const documented = docs as FunctionSpec[];
const portuguese = SpreadsheetDialect.define({
  ...commaDecimalSeparators,
  translations: {
    SUM: "SOMA",
    VLOOKUP: "PROCV",
    IF: "SE",
    AVERAGE: "MÉDIA",
    TRUE: "VERDADEIRO",
    FALSE: "FALSO",
    "#N/A": "#N/D",
    "#VALUE!": "#VALOR!",
  },
  functions: [
    ...documented.filter((fn) => fn.name !== "VLOOKUP"),
    ...lookups.spec.functions!,
    { name: "MYFN", userDefined: true, helpUrl: "https://example.com/myfn", parameters: [{ name: "x" }] },
  ],
});
const portugueseEditor = [
  editing,
  pointing(),
  spreadsheet({ dialect: portuguese }),
  referenceHighlighting(),
  syntaxHighlighting(highlight),
];

export function FunctionsDemo() {
  const [english, setEnglish] = React.useState("");
  return (
    <FormulaBar
      doc="=PROCV(A1;B1:C9;2;FALSO)+SOMA(1,5;MYFN(A2))"
      extensions={portugueseEditor}
      onChange={(formula) => setEnglish(translateFormula(formula, portuguese.config, { toEnglish: true }))}
    >
      <p className="m-0 font-mono text-xs text-muted-foreground">In English: {english}</p>
    </FormulaBar>
  );
}

const withFunctions = spreadsheet({ dialect: SpreadsheetDialect.define({ functions: documented }) });

const themed = [
  editing,
  withFunctions,
  theme,
  pointing({ defaultKeymap: false }),
  Prec.highest(keymap.of(excelKeymap.filter((binding) => binding.key !== "F4"))),
  Prec.lowest(keymap.of(entryHistoryKeymap)),
];

export function ThemeDemo() {
  return <FormulaBar doc="=SUM(A1:B2, C3)+AVERAGE(D4, A1:B2)" extensions={themed} />;
}

export function ReactDemo() {
  return (
    <section
      aria-label="Live example"
      className="rounded-xl border border-border p-4 pt-12 sm:p-7 sm:pt-12"
      style={{ "--cell-padding": `${CELL_PADDING}px` } as React.CSSProperties}
    >
      <FormulaEditor />
    </section>
  );
}

const serverNames = ["Revenue", "Revenue.Q1", "Revenue.Q2", "Region", "Rate", "Returns"];
// The server, a moment away, answering with the names that start with the prefix.
const fetchNames = (prefix: string, signal: AbortSignal) =>
  new Promise<string[]>((resolve, reject) => {
    const timer = setTimeout(() => resolve(serverNames.filter((name) => name.toLowerCase().startsWith(prefix.toLowerCase()))), 150);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });
const completing = [
  editing,
  withFunctions,
  pointing(),
  referenceHighlighting(),
  syntaxHighlighting(highlight),
  spreadsheetLanguage.data.of({
    autocomplete: ifOperand(async (context) => {
      const word = context.matchBefore(/[\w.]*/)!;
      const controller = new AbortController();
      context.addEventListener("abort", () => controller.abort());
      const names = await fetchNames(word.text, controller.signal);
      return { from: word.from, options: names.map((label) => ({ label, type: "variable" })) };
    }),
  }),
];

export function CompletionDemo() {
  return <FormulaBar doc="=SUM(Re" extensions={completing} />;
}

const workbookFunctions: Record<string, string[]> = { MARGIN: ["price", "cost"], TAXED: ["amount", "[rate]"] };
// The server, a moment away, answering with the parameters of the workbook's function.
const fetchParameters = (name: string) =>
  new Promise<string[] | null>((resolve) => setTimeout(() => resolve(workbookFunctions[name.toUpperCase()] ?? null), 150));
const hinting = [
  editing,
  withFunctions,
  pointing(),
  referenceHighlighting(),
  syntaxHighlighting(highlight),
  spreadsheetLanguage.data.of({
    signatureHelp: signatureFromTree({
      argumentList: "ArgList",
      separator: "Separator",
      lookup: async ({ name }) => {
        const parameters = await fetchParameters(name);
        return parameters && [{ label: `${name}(${parameters.join(", ")})`, parameters: parameters.map((label) => ({ label })) }];
      },
    }),
  }),
];

export function ParameterHintsDemo() {
  return <FormulaBar doc="=MARGIN(B2, " extensions={hinting} />;
}

const dialects = { Excel, "Google Sheets": GoogleSheets };
const dialect = new Compartment();
const linted = [
  dialect.of(spreadsheet({ dialect: Excel })),
  editing,
  pointing(),
  referenceHighlighting(),
  syntaxHighlighting(highlight),
  lint,
];

export function LintDemo() {
  const [name, setName] = React.useState<keyof typeof dialects>("Excel");
  const view = React.useRef<EditorView>(null);
  const choose = (next: keyof typeof dialects) => {
    setName(next);
    view.current?.dispatch({ effects: dialect.reconfigure(spreadsheet({ dialect: dialects[next] })) });
  };
  return (
    <FormulaBar doc="=SUM(A1#, {A1})" extensions={linted} view={view}>
      <label className="text-xs text-muted-foreground">
        Dialect
        <select
          className="ml-1.5 rounded-md border border-border bg-background px-1.5 py-0.5 text-xs text-foreground max-sm:text-base"
          value={name}
          onChange={(e) => choose(e.target.value as keyof typeof dialects)}
        >
          {Object.keys(dialects).map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
      </label>
    </FormulaBar>
  );
}
