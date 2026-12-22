export const enum Ch {
  Space = 32,
  Bang = 33,
  Hash = 35,
  Dollar = 36,
  Quote = 39,
  ParenL = 40,
  Plus = 43,
  Minus = 45,
  Dot = 46,
  Slash = 47,
  _0 = 48,
  _9 = 57,
  Colon = 58,
  Semicolon = 59,
  Equals = 61,
  Question = 63,
  At = 64,
  A = 65,
  Z = 90,
  BracketL = 91,
  Backslash = 92,
  BracketR = 93,
  Underscore = 95,
  a = 97,
  c = 99,
  e = 101,
  r = 114,
  z = 122,
  BraceL = 123,
  Nbsp = 160,
  DottedI = 304
}

// As `\s` and `trim` read spaces.
export function isSpace(ch: number): boolean {
  return ch == Ch.Space || ch >= 9 && ch <= 13 || ch == Ch.Nbsp || ch == 0x1680 ||
    ch >= 0x2000 && ch <= 0x200a ||
    ch == 0x2028 || ch == 0x2029 || ch == 0x202f || ch == 0x205f || ch == 0x3000 || ch == 0xfeff
}

export function isDigit(ch: number): boolean {
  return ch >= Ch._0 && ch <= Ch._9
}

export function isAsciiLetter(ch: number): boolean {
  return ch >= Ch.A && ch <= Ch.Z || ch >= Ch.a && ch <= Ch.z
}

// From U+00A1 on, any character but a space may be in a name, letters, symbols and emoji alike,
// as Excel takes `x×y` and `½`.
function isWordStart(ch: number): boolean {
  return isAsciiLetter(ch) || ch == Ch.Underscore || ch == Ch.Backslash || ch > Ch.Nbsp && !isSpace(ch)
}

// Whether a name may start with the character code, where the codes in `separators` end names.
export function isNameStart(ch: number, separators: readonly number[]): boolean {
  return isWordStart(ch) && !separators.includes(ch)
}

// Whether a name may hold the character code, where the codes in `separators` end names.
export function isNameChar(ch: number, separators: readonly number[]): boolean {
  return (isWordStart(ch) || isDigit(ch) || ch == Ch.Dot || ch == Ch.Question || ch == Ch.Dollar) &&
    !separators.includes(ch)
}

export function isErrorNameChar(ch: number, separators: readonly number[]): boolean {
  return ch == Ch.Slash || ch != Ch.Question && isNameChar(ch, separators)
}

const syntax = "#!'\"()[]{}:+-*/^&=<>%@"

// Names may hold `\` and `.`, which end a name where a locale separates with them.
export function canSeparate(ch: number): boolean {
  return ch == Ch.Backslash || ch == Ch.Dot ||
    !isSpace(ch) && !isNameChar(ch, []) && !syntax.includes(String.fromCharCode(ch))
}

// Keeps every offset: `ß` stays one character, lower case first folds `ẞ` with `ß`, and `İ` is `I`.
function upperChar(ch: number): string {
  if (ch >= Ch.a && ch <= Ch.z) return String.fromCharCode(ch - 32)
  if (ch < 128) return String.fromCharCode(ch)
  if (ch == Ch.DottedI) return "I"
  let char = String.fromCharCode(ch), lower = char.toLowerCase()
  if (lower.length == 1) char = lower
  let upper = char.toUpperCase()
  return upper.length == 1 ? upper : char
}

/// Upper-cases a name as the parser compares names, keeping every
/// offset.
/// @hide
export function foldName(text: string): string {
  let out = ""
  for (let i = 0; i < text.length; i++) out += upperChar(text.charCodeAt(i))
  return out
}
