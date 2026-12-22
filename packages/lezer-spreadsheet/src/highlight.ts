import {styleTags, tags as t} from "@lezer/highlight"

export const spreadsheetHighlight = styleTags({
  Number: t.number,
  String: t.string,
  Boolean: t.bool,
  "Error RefError": t.atom,
  "Function RefFunction": t.function(t.variableName),
  UserFunction: t.function(t.special(t.variableName)),
  "Cell Column Row": t.special(t.variableName),
  "Name OptionalParameter": t.variableName,
  ReservedName: t.standard(t.variableName),
  "SheetName File DdeTopic": t.namespace,
  TableName: t.typeName,
  "ColumnName FieldName": t.propertyName,
  SpecialItem: t.keyword,
  'ArithOp "%"': t.arithmeticOperator,
  CompareOp: t.compareOperator,
  'ConcatOp "@" "#"': t.operator,
  '":" "::" "!" "\'" TrimRangeOp': t.punctuation,
  '"."': t.derefOperator,
  'CellContent/"=" Formula/"=" ArrayFormula/"="': t.definitionOperator,
  "Separator RowSeparator": t.separator,
  "( )": t.paren,
  "{ }": t.brace,
  "[ ]": t.squareBracket
})
