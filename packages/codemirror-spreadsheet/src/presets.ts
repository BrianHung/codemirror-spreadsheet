import { excelDialect, googleSheetsDialect } from "lezer-spreadsheet";
import type { SpreadsheetConfig } from "./config";
import { excelKeymap, googleSheetsKeymap } from "./pointing/keymap";

/** Options that make the editor behave like Excel's. Their values follow Excel, so they may change in a minor version. */
export const excel: Readonly<SpreadsheetConfig> = {
  dialect: excelDialect,
  argumentHintPosition: "below",
  escapeClosesArgumentHint: true,
  completionMatch: "substring",
  completionOrder: "alphabetical",
  acceptOnEnter: false,
  commitOnArrow: "unpointed",
  repointOnToggle: false,
  pointAfterEdit: false,
  keepAbsolute: false,
  keymap: excelKeymap,
};

/** Options that make the editor behave like Google Sheets'. Their values follow Google Sheets, so they may change in a minor version. */
export const googleSheets: Readonly<SpreadsheetConfig> = {
  dialect: googleSheetsDialect,
  argumentHintPosition: "below",
  escapeClosesArgumentHint: false,
  completionMatch: "prefix",
  completionOrder: "shortest",
  acceptOnEnter: true,
  commitOnArrow: "text",
  repointOnToggle: true,
  pointAfterEdit: true,
  keepAbsolute: true,
  keymap: googleSheetsKeymap,
};
