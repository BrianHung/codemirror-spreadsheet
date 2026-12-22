import { engine, sheet } from "./hyperformula";

export function cellValue(row: number, column: number) {
  const value = engine.getCellValue({ sheet, row, col: column });
  if (value === null) return "";
  return typeof value === "object" ? value.value : String(value);
}

export const cellText = (row: number, column: number) => String(engine.getCellSerialized({ sheet, row, col: column }) ?? "");
