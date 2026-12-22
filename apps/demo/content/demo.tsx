"use client";

import { TabBar } from "@brianhung/docs-ui/components/tab-bar";
import { syntaxTree } from "@codemirror/language";
import { type EditorState, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, placeholder } from "@codemirror/view";
import { highlightTree } from "@lezer/highlight";
import {
  Excel,
  GoogleSheets,
  formulaReferences,
  Numbers,
  referenceColor,
  type SpreadsheetDialect,
  setFormulaModeEffect,
} from "codemirror-spreadsheet";
import { columnLetters, commaDecimalSeparators } from "lezer-spreadsheet";
import * as React from "react";
import { SheetPreview } from "@/components/sheet-preview";
import { ironcalc, type Workbook } from "@/engines";
import { HEADER_HEIGHT, ROW_HEIGHT } from "@/grid-metrics";
import { highlight } from "@/highlight";
import { mountSheet, type Sheet, type SheetOptions } from "@/sheet";

const COLUMNS = 8;
const ROWS = 10;
const ACTIVE = { row: 1, column: 5 };

const examples: { name: string; formula: string }[] = [
  { name: "References", formula: "=SUM(B2:B6)*(1+TaxRate)" },
  { name: "Sheets", formula: "='Q1 Sales'!B2 + Prices!$C$3" },
  { name: "Operators", formula: "=SUM(INDEX(A1:D6, 2, 2):C4 C:C)" },
  { name: "Tables", formula: "=SUM(Orders[Sales])/Orders[@Units]" },
  { name: "Unclosed", formula: '=IF(B2>C2, "profit", ROUND(AVERAGE(B2:B6' },
];

// The size of a new sheet in each, which pointing reaches past the rows shown. A Numbers table ends
// where it is drawn.
const sizes: Record<string, { maxRows: number; maxColumns: number }> = {
  excel: { maxRows: 1048576, maxColumns: 16384 },
  googleSheets: { maxRows: 1000, maxColumns: 26 },
};
// What each spreadsheet's grid does around the editor: after Tab, Excel on the web and Numbers take
// Enter down from the last cell, in Numbers a Shift-click adds a reference as a click does and a
// double-click leaves the caret at the end, and after a click on another sheet's tab, Google Sheets
// and Numbers keep the formula's cell selected.
const grids: Record<string, Pick<SheetOptions, "tabReturns" | "shiftExtends" | "otherSheetStays" | "caretAtClick">> = {
  excel: { tabReturns: false },
  googleSheets: { otherSheetStays: true },
  numbers: { tabReturns: false, shiftExtends: false, otherSheetStays: true, caretAtClick: false },
};
// A Numbers reference to another sheet goes through a table on it.
const numbersTable = { name: "Table 1", columns: [], sheet: "Sheet 2" };
// Each spreadsheet's dialect, with its keys and editing. Without one, the editor doesn't point.
const dialects: Record<string, SpreadsheetDialect> = {
  excel: Excel,
  googleSheets: GoogleSheets,
  numbers: Numbers,
};

const writer = (comma: boolean) => (formula: string) => (comma ? formula.replace(/, /g, "; ") : formula);

const workbook = (comma: boolean): Workbook => ({
  sheets: {
    Sheet1: [
      ["Item", "Sales", "Cost", "Units", "", "", "", 0.2],
      ["Tea", 120, 80, 12, "", writer(comma)(examples[0]!.formula)],
      ["Coffee", 340, 210, 30],
      ["Cocoa", 95, 60, 8],
      ["Milk", 60, 45, 20],
      ["Sugar", 30, 12, 15],
    ],
    Prices: [
      ["Item", "Buy", "Sell"],
      ["Tea", 2, 4],
      ["Coffee", 3, 7],
    ],
    "Q1 Sales": [
      ["Item", "Sales"],
      ["Tea", 310],
    ],
    "My Sheet": [],
    "Sheet 2": [[], ["", 7]],
  },
  names: { TaxRate: "=Sheet1!$H$1", Sales: "=Sheet1!$B$2:$B$9" },
  commaDecimal: comma,
});

// The first frame, while IronCalc loads and Glide measures its canvas.
function FirstSheet() {
  const cells = workbook(false).sheets.Sheet1!;
  // Cached display value for the initial formula in F2.
  const result = 774;
  return (
    <div
      aria-hidden="true"
      className="sheet-preview pointer-events-none absolute inset-0 grid overflow-hidden rounded-lg border border-border bg-background tabular-nums"
      style={{
        gridTemplateColumns: `var(--marker-width) repeat(${COLUMNS}, minmax(64px, 1fr))`,
        gridTemplateRows: `${HEADER_HEIGHT}px repeat(${ROWS}, ${ROW_HEIGHT}px)`,
      }}
    >
      <span />
      {Array.from({ length: COLUMNS }, (_, i) => (
        <span key={columnLetters(i)}>{columnLetters(i)}</span>
      ))}
      {Array.from({ length: ROWS }, (_, row) => (
        <React.Fragment key={String(row + 1)}>
          <span>{row + 1}</span>
          {Array.from({ length: COLUMNS }, (_, column) => {
            const active = row === ACTIVE.row && column === ACTIVE.column;
            const value = active ? result : cells[row]?.[column];
            return (
              <div
                key={columnLetters(column)}
                className={typeof value === "number" ? "text-right" : undefined}
                data-active={active || undefined}
              >
                {value}
              </div>
            );
          })}
        </React.Fragment>
      ))}
      <div
        className="absolute inset-0 border border-blue-500 bg-blue-500/15 dark:border-blue-400 dark:bg-blue-400/15"
        style={{ gridArea: "3 / 3 / span 5 / span 1" }}
      />
      <div
        className="absolute inset-0 border border-red-500 bg-red-500/15 dark:border-red-400 dark:bg-red-400/15"
        style={{ gridArea: "2 / 9 / span 1 / span 1" }}
      />
    </div>
  );
}

const firstSheet = <FirstSheet />;
const sheets = ["Sheet1", "Prices", "Q1 Sales", "My Sheet"];
const numbersSheets = [...sheets.slice(0, 3), "Sheet 2"];

const hoverRange = StateEffect.define<{ from: number; to: number } | null>();
const hoverField = StateField.define({
  create: () => Decoration.none,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(hoverRange)) {
        const r = effect.value;
        return r && r.to > r.from ? Decoration.set([Decoration.mark({ class: "tree-hover" }).range(r.from, r.to)]) : Decoration.none;
      }
    }
    return tr.docChanged ? Decoration.none : value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

function renderTree(pre: HTMLElement, state: EditorState, view: () => EditorView) {
  pre.textContent = "";
  const tree = syntaxTree(state);
  const classAt = new Map<number, string>();
  highlightTree(tree, highlight, (from, _to, classes) => classAt.set(from, classes));
  const references = formulaReferences(state);
  const colorAt = (pos: number) => {
    const ref = references.find((ref) => pos >= ref.from && pos < ref.to);
    return ref && referenceColor(state, ref.colorIndex);
  };

  // The lines' positions are in `state`, which may be the in-cell editor's, or one the formula bar
  // replaced when another cell was selected.
  const hover = (range: { from: number; to: number } | null) => {
    const target = view();
    if (target.state.doc.eq(state.doc)) target.dispatch({ effects: hoverRange.of(range) });
  };
  const cursor = tree.cursor();
  let depth = 0;
  for (;;) {
    const { from, to } = cursor;
    const line = pre.appendChild(document.createElement("div"));
    line.append("  ".repeat(depth));
    line.onmouseenter = () => hover({ from, to });
    line.onmouseleave = () => hover(null);
    const name = line.appendChild(document.createElement("span"));
    name.className = cursor.type.isError ? "error" : "node";
    name.textContent = cursor.type.isError ? "⚠ error" : cursor.name;
    const leafText = state.sliceDoc(from, to);
    if (!cursor.node.firstChild && leafText) {
      if (leafText === cursor.name) {
        name.className = classAt.get(from) ?? "tok-punct";
      } else {
        const text = line.appendChild(document.createElement("span"));
        text.className = `text ${classAt.get(from) ?? ""}`;
        const color = colorAt(from);
        if (color) text.style.color = color;
        text.textContent = leafText;
      }
    }
    if (cursor.firstChild()) {
      depth++;
      continue;
    }
    while (!cursor.nextSibling()) {
      if (!cursor.parent()) return;
      depth--;
    }
  }
}

const select = "ml-1.5 rounded-md border border-border bg-background px-1.5 py-0.5 text-xs text-foreground max-sm:text-base";

export function FormulaDemo() {
  const card = React.useRef<HTMLElement>(null);
  const preview = React.useRef<HTMLDivElement>(null);
  const tree = React.useRef<HTMLPreElement>(null);
  const sheet = React.useRef<Sheet>(null);
  const [comma, setComma] = React.useState(false);
  const autoClose = React.useRef(true);
  const [app, setApp] = React.useState("excel");
  const [example, setExample] = React.useState(examples[0]!.name);
  const written = writer(comma);
  const tabs = app === "numbers" ? numbersSheets : sheets;

  React.useEffect(() => {
    let current = true;
    let mounted: Sheet | null = null;
    ironcalc(workbook(comma)).then((engine) => {
      if (!current) return engine.destroy();
      let lastTree: unknown;
      sheet.current = mounted = mountSheet(preview.current!, engine, {
        rows: ROWS,
        columns: COLUMNS,
        ...sizes[app],
        ...grids[app],
        active: ACTIVE,
        sheet: "Sheet1",
        pointing: app in dialects,
        closeBrackets: autoClose.current,
        hintsAbove: !(app in dialects),
        sharedEffects: (tr) => (tr.isUserEvent("input.type") ? tr.effects : []),
        dialect: { ...dialects[app]?.spec, ...(comma ? commaDecimalSeparators : undefined) },
        context: {
          sheets: tabs,
          names: [
            { name: "TaxRate", refersTo: "Sheet1!$H$1" },
            { name: "Sales", refersTo: "Sheet1!$B$2:$B$9" },
          ],
          tables: [{ name: "Orders", columns: ["Item", "Sales", "Cost", "Units"] }, ...(app === "numbers" ? [numbersTable] : [])],
        },
        extensions: [
          EditorView.editorAttributes.of({ class: `look-${app}` }),
          placeholder("=SUM(A1:B2)"),
          hoverField,
          EditorView.updateListener.of(({ state }) => {
            if (syntaxTree(state) === lastTree) return;
            lastTree = syntaxTree(state);
            renderTree(tree.current!, state, () => sheet.current!.view);
          }),
        ],
      });
      renderTree(tree.current!, sheet.current.view.state, () => sheet.current!.view);
      setExample(examples[0]!.name);
      card.current!.dataset.dialect = app;
      card.current!.dataset.closeBrackets = String(autoClose.current);
    });
    return () => {
      current = false;
      // The grid has a separate React root. Unmount it after this tree's update finishes.
      queueMicrotask(() => mounted?.destroy());
      if (sheet.current === mounted) sheet.current = null;
    };
  }, [comma, app, tabs]);

  const choose = (name: string) => {
    setExample(name);
    const view = sheet.current?.view;
    if (!view) return;
    const text = written(examples.find((e) => e.name === name)!.formula);
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text },
      selection: { anchor: text.length },
      effects: setFormulaModeEffect.of("enter"),
    });
    view.focus();
  };

  return (
    <div className="flex flex-col gap-3">
      <TabBar
        label="Example formulas"
        size="sm"
        bordered={false}
        value={example}
        onValueChange={choose}
        items={examples.map((e) => ({ value: e.name, label: <span title={written(e.formula)}>{e.name}</span> }))}
      />
      <section ref={card} id="demo" aria-label="Live demo" className="overflow-hidden rounded-xl border border-border">
        <SheetPreview ref={preview} rows={ROWS} sheets={tabs} modeId="mode" formula={examples[0]!.formula} preview={firstSheet} />
        <div className="border-t border-border bg-code">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-3.5 py-2 font-mono text-xs text-muted-foreground">
            <span>Syntax tree</span>
            <span className="flex flex-wrap items-center gap-3.5 [font-family:system-ui,sans-serif]">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  defaultChecked
                  onChange={(e) => {
                    autoClose.current = e.target.checked;
                    sheet.current?.setCloseBrackets(autoClose.current);
                    card.current!.dataset.closeBrackets = String(autoClose.current);
                  }}
                />
                Close brackets
              </label>
              <label>
                Separator
                <select
                  id="separator"
                  className={select}
                  value={comma ? "comma" : "default"}
                  onChange={(e) => setComma(e.target.value === "comma")}
                >
                  <option value="default">comma</option>
                  <option value="comma">semicolon</option>
                </select>
              </label>
              <label>
                Dialect
                <select id="dialect" className={select} value={app} onChange={(e) => setApp(e.target.value)}>
                  <option value="">none</option>
                  <option value="excel">excel</option>
                  <option value="googleSheets">gsheets</option>
                  <option value="numbers">numbers</option>
                </select>
              </label>
            </span>
          </div>
          <pre
            ref={tree}
            className="tree m-0 empty:h-[300px] max-h-[300px] overflow-auto max-sm:max-h-40 px-3.5 py-3 font-mono text-[13px] leading-[1.7]"
            role="group"
            aria-label="Syntax tree of the formula"
          />
        </div>
      </section>
      <p className="text-sm text-muted-foreground">Click a cell, type =, then point with the arrow keys or by clicking cells.</p>
    </div>
  );
}
