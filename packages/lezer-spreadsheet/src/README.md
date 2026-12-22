A [lezer](https://lezer.codemirror.net/) grammar for Excel, Google Sheets
and Apple Numbers formulas, following
[Aivaloglou, Hoepelman and Hermans](https://doi.org/10.1109/SCAM.2015.7335408)
(SCAM 2015). A run of operators of one precedence is one `BinaryExpression`.

### Parsing

@parser
@parserConfig
@FormulaConfig
@resolveDialect

### Dialects

@Dialect

@defaultDialect
@excelDialect
@googleSheetsDialect
@numbersDialect
@commaDecimalSeparators

@CellPosition
@ReferenceNotation

### Cells

@ReferenceEnd
@AxisPosition

@parseEnd
@formatEnd
@columnLetters
