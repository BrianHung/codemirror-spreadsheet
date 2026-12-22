import { Prec } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { entryHistoryKeymap, excelKeymap, pointing } from "codemirror-spreadsheet";
import { grid, workbook } from "./grid";

export const keys = [
  pointing({
    defaultKeymap: false,
    move: (_state, from, by) => grid.cellAfter(from, by),
    formatReference: (_state, reference) => workbook.tableColumnAt(reference.range),
  }),
  Prec.highest(keymap.of(excelKeymap.filter((binding) => binding.key !== "F4"))),
  Prec.lowest(keymap.of(entryHistoryKeymap)),
];
