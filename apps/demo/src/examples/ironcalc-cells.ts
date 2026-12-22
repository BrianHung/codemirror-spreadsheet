import { model } from "./ironcalc";

export const cellValue = (row: number, column: number) => model.getFormattedCellValue(0, row + 1, column + 1);
export const cellText = (row: number, column: number) => model.getCellContent(0, row + 1, column + 1);
