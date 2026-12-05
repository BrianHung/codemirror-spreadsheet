"use client";

import { Tabs } from "@brianhung/docs-ui";
import { syntaxTree } from "@codemirror/language";
import { type EditorState, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, placeholder } from "@codemirror/view";
import { highlightTree } from "@lezer/highlight";
import { commaDecimalDialect, excel, getReferences, googleSheets, type SpreadsheetConfig, setFormulaMode } from "codemirror-spreadsheet";
import * as React from "react";
import { SheetPreview } from "@/components/sheet-preview";
import { hyperformula, type Workbook } from "@/engines";
import { highlight } from "@/highlight";
import { mountSheet, type Sheet } from "@/sheet";

const COLUMNS = 8;
const ROWS = 10;
const ACTIVE = { row: 1, column: 5 };

const examples: { name: string; formula: string }[] = [
  { name: "References", formula: "=SUM(B2:B6)*(1+TaxRate)" },
  { name: "Sheets", formula: "='Q1 Sales'!B2 + Prices!$C$3" },
  { name: "Operators", formula: "=SUM(INDEX(A1:D6, 2, 2):C4 C:C)" },
  { name: "Tables", formula: "=SUM(Orders[Sales])/Orders[@Units]" },
  { name: "Unfinished", formula: '=IF(B2>C2, "profit", ROUND(AVERAGE(B2:B6' },
];

const presets: Record<string, SpreadsheetConfig> = { excel, googleSheets };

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
  },
  names: { TaxRate: "=Sheet1!$H$1", Sales: "=Sheet1!$B$2:$B$9" },
  commaDecimal: comma,
});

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
  const references = getReferences(state);
  const colorAt = (pos: number) => references.find((ref) => pos >= ref.from && pos < ref.to)?.color;

  const cursor = tree.cursor();
  let depth = 0;
  for (;;) {
    const { from, to } = cursor;
    const line = pre.appendChild(document.createElement("div"));
    line.append("  ".repeat(depth));
    line.onmouseenter = () => view().dispatch({ effects: hoverRange.of({ from, to }) });
    line.onmouseleave = () => view().dispatch({ effects: hoverRange.of(null) });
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
  const [preset, setPreset] = React.useState("");
  const [example, setExample] = React.useState(examples[0]!.name);
  const written = writer(comma);

  React.useEffect(() => {
    let current = true;
    hyperformula(workbook(comma)).then((engine) => {
      if (!current) return;
      const config = presets[preset] ?? {};
      let lastTree: unknown;
      sheet.current?.destroy();
      sheet.current = mountSheet(preview.current!, engine, {
        rows: ROWS,
        columns: COLUMNS,
        active: ACTIVE,
        sheet: "Sheet1",
        config: {
          sheets: ["Sheet1", "Prices", "Q1 Sales"],
          names: [
            { name: "TaxRate", refersTo: "Sheet1!$H$1" },
            { name: "Sales", refersTo: "Sheet1!$B$2:$B$9" },
          ],
          tables: [{ name: "Orders", columns: ["Item", "Sales", "Cost", "Units"] }],
          ...config,
          dialect: { ...config.dialect, ...(comma ? commaDecimalDialect : undefined) },
        },
        extensions: [
          EditorView.editorAttributes.of({ class: `look-${preset}` }),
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
      card.current!.dataset.preset = preset;
    });
    return () => {
      current = false;
    };
  }, [comma, preset]);

  React.useEffect(() => () => sheet.current?.destroy(), []);

  const choose = (name: string) => {
    setExample(name);
    const view = sheet.current?.view;
    if (!view) return;
    const text = written(examples.find((e) => e.name === name)!.formula);
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text },
      selection: { anchor: text.length },
      effects: setFormulaMode.of("enter"),
    });
    view.focus();
  };

  return (
    <div className="flex flex-col gap-3">
      <Tabs
        label="Example formulas"
        size="sm"
        bordered={false}
        value={example}
        onChange={choose}
        items={examples.map((e) => ({ value: e.name, label: <span title={written(e.formula)}>{e.name}</span> }))}
      />
      <section ref={card} id="demo" aria-label="Live demo" className="overflow-hidden rounded-xl border border-border">
        <SheetPreview ref={preview} modeId="mode" />
        <div className="border-t border-border bg-code">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-3.5 py-2 font-mono text-xs text-muted-foreground">
            <span>Syntax tree</span>
            <span className="flex gap-3.5 font-sans">
              <label>
                Dialect
                <select
                  id="dialect"
                  className={select}
                  value={comma ? "comma" : "default"}
                  onChange={(e) => setComma(e.target.value === "comma")}
                >
                  <option value="default">1.5 · SUM(a, b)</option>
                  <option value="comma">1,5 · SUM(a; b)</option>
                </select>
              </label>
              <label>
                Preset
                <select id="preset" className={select} value={preset} onChange={(e) => setPreset(e.target.value)}>
                  <option value="">none</option>
                  <option value="excel">excel</option>
                  <option value="googleSheets">googleSheets</option>
                </select>
              </label>
            </span>
          </div>
          <pre
            ref={tree}
            className="tree m-0 max-h-[300px] overflow-auto px-3.5 py-3 font-mono text-[13px] leading-[1.7]"
            role="group"
            aria-label="Syntax tree of the formula"
          />
        </div>
      </section>
    </div>
  );
}
