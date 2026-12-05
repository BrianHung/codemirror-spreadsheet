import { expect, it } from "vitest";
import {
  columnIndex,
  columnLetters,
  formatCell,
  formatColumn,
  formatRow,
  parseCell,
  parseColumn,
  parseRow,
  type ReferenceNotation,
} from "../src";

const r1c1: ReferenceNotation = { style: "R1C1", origin: { row: 4, column: 2 } };

it("A1: reads cells, rows and columns with their $ signs, and nothing off the sheet", () => {
  for (const [letters, index] of [
    ["A", 0],
    ["Z", 25],
    ["AA", 26],
    ["XFD", 16383],
  ] as const) {
    expect(columnIndex(letters)).toBe(index);
    expect(columnLetters(index)).toBe(letters);
  }
  expect(columnIndex("xfd")).toBe(16383);
  expect(parseCell("B3")).toEqual({ row: 2, column: 1, rowAbsolute: false, columnAbsolute: false });
  expect(parseCell("$B3")).toMatchObject({ columnAbsolute: true, rowAbsolute: false });
  expect(parseCell("b$3")).toMatchObject({ row: 2, column: 1, rowAbsolute: true });
  expect(parseCell("XFD1048576")).toMatchObject({ row: 1048575, column: 16383 });
  for (const text of ["A0", "XFE1", "A1048577", "A12345678", "ABCD1", "A", "1", ""]) expect(parseCell(text), text).toBeNull();
  expect(parseRow("$3")).toEqual({ index: 2, absolute: true });
  expect(parseColumn("C")).toEqual({ index: 2, absolute: false });
  expect(parseRow("0")).toBeNull();
  expect(parseColumn("XFE")).toBeNull();
});

it("R1C1: resolves relative parts against the origin, and reads nothing off the sheet or in A1", () => {
  expect(parseCell("R1C1", r1c1)).toEqual({ row: 0, column: 0, rowAbsolute: true, columnAbsolute: true });
  expect(parseCell("R[-1]C", r1c1)).toEqual({ row: 3, column: 2, rowAbsolute: false, columnAbsolute: false });
  expect(parseCell("rc[2]", r1c1)).toMatchObject({ row: 4, column: 4 });
  expect(parseRow("R[1]", r1c1)).toEqual({ index: 5, absolute: false });
  expect(parseColumn("C3", r1c1)).toEqual({ index: 2, absolute: true });
  for (const text of ["R[-5]C", "RC[-3]", "R0C1", "R1C16385", "A1"]) expect(parseCell(text, r1c1), text).toBeNull();
  expect(parseCell("R1C1")).toBeNull();
});

it("writes what it reads, in both notations", () => {
  for (const text of ["A1", "$A$1", "A$1", "$XFD1048576"]) expect(formatCell(parseCell(text)!)).toBe(text);
  expect(formatRow({ index: 2, absolute: true })).toBe("$3");
  expect(formatColumn({ index: 27, absolute: false })).toBe("AB");
  for (const text of ["R1C1", "R[-1]C", "RC[2]", "R3C[-2]"]) expect(formatCell(parseCell(text, r1c1)!, r1c1)).toBe(text);
});
