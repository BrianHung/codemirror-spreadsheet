import type { EditorState } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { parseCell, parseColumn, parseRow, type ReferenceNotation } from "lezer-spreadsheet";

const plainSheet = /^[\p{L}_][\p{L}\p{N}_.]*$/u;
const prefixPattern = /^(?:'((?:[^']|'')*)'|(\[[^\]]*\])?([^'![\]]*))!/;
// A name that reads as a reference in any product's grid is quoted: Google Sheets has more columns than Excel.
const anyGrid: ReferenceNotation = { rows: Infinity, columns: Infinity };
const r1c1: ReferenceNotation = { ...anyGrid, style: "R1C1" };

const looksLikeReference = (name: string) =>
  !!(parseCell(name, anyGrid) ?? parseCell(name, r1c1) ?? parseRow(name, r1c1) ?? parseColumn(name, r1c1));

export function quoteSheetName(name: string): string {
  return plainSheet.test(name) && !looksLikeReference(name) ? name : `'${name.replace(/'/g, "''")}'`;
}

export function parseSheetPrefix(text: string): { sheet: string | null; file: string | null; rest: string } {
  const match = prefixPattern.exec(text);
  const noPrefix = { sheet: null, file: null, rest: text };
  if (!match) return noPrefix;
  const [prefix, quoted, bracketedFile, plain] = match;
  const rest = text.slice(prefix.length);
  if (quoted === undefined) {
    if (!plain && !bracketedFile) return noPrefix;
    return { sheet: plain || null, file: bracketedFile?.slice(1, -1) ?? null, rest };
  }
  const unquoted = quoted.replace(/''/g, "'");
  const [, path = "", name = null, sheet = unquoted] = /^(.*)\[([^\]]*)\](.*)$/.exec(unquoted) ?? [];
  return { sheet: sheet || null, file: name === null ? null : path + name, rest };
}

export interface SheetPrefix {
  file: string | null;
  sheet: string | null;
  sheetTo: string | null;
  to: number;
}

export function sheetPrefixOf(reference: SyntaxNode, state: EditorState): SheetPrefix {
  let qualified: SyntaxNode | null = reference;
  while (qualified && qualified.name !== "QualifiedReference") qualified = qualified.firstChild;
  const name = (node: SyntaxNode | null | undefined) => (node ? state.sliceDoc(node.from, node.to).replace(/''/g, "'") : null);
  const sheets = qualified?.getChild("SheetRange")?.getChildren("SheetName") ?? qualified?.getChildren("SheetName") ?? [];
  return {
    file: name(qualified?.getChild("File"))?.replace(/[[\]]/g, "") ?? null,
    sheet: name(sheets[0]),
    sheetTo: name(sheets[1]),
    to: qualified?.getChild("!")?.to ?? reference.from,
  };
}
