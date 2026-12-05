import type { InputStream } from "@lezer/lr";

export enum Ch {
  Tab = 9,
  Newline = 10,
  Return = 13,
  Space = 32,
  Bang = 33,
  Hash = 35,
  Dollar = 36,
  Percent = 37,
  Quote = 39,
  ParenL = 40,
  Plus = 43,
  Minus = 45,
  Dot = 46,
  Slash = 47,
  Colon = 58,
  Semicolon = 59,
  Equals = 61,
  Question = 63,
  At = 64,
  BracketL = 91,
  Backslash = 92,
  BracketR = 93,
  BraceL = 123,
  Underscore = 95,
  LowerC = 99,
  LowerE = 101,
  LowerR = 114,
  Nbsp = 160,
}

export const isLetterOf = (ch: number, lower: Ch) => (ch | 32) === lower;
export const isDigit = (ch: number) => ch >= 48 && ch <= 57;
export const isAsciiLetter = (ch: number) => (ch >= 65 && ch <= 90) || (ch >= 97 && ch <= 122);
export const isSpace = (ch: number) => ch === Ch.Space || ch === Ch.Tab || ch === Ch.Newline || ch === Ch.Return || ch === Ch.Nbsp;
export const isExtended = (ch: number) =>
  ch > 160 && !(ch >= 0x2000 && ch <= 0x200a) && ch !== 0x2028 && ch !== 0x2029 && ch !== 0x202f && ch !== 0x3000;
export const isWordStart = (ch: number) => isAsciiLetter(ch) || ch === Ch.Underscore || ch === Ch.Backslash || isExtended(ch);
export const isWordChar = (ch: number) => isWordStart(ch) || isDigit(ch) || ch === Ch.Dot || ch === Ch.Question || ch === Ch.Dollar;

export const MAX_WORD = 255;

export function wordEnd(input: InputStream, offset: number): number {
  const most = offset + MAX_WORD;
  while (offset < most && isWordChar(input.peek(offset))) offset++;
  return offset;
}

export function slice(input: InputStream, from: number, to: number): string {
  let out = "";
  for (let i = from; i < to; i++) out += String.fromCharCode(input.peek(i));
  return out;
}
