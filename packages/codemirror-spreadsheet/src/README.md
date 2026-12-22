A spreadsheet formula editor for [CodeMirror](https://codemirror.net/),
built on the [`lezer-spreadsheet`](#lezer-spreadsheet) grammar.

### Setup

@spreadsheet
@formulaContext
@FormulaContext
@NameSpec
@TableSpec

### Dialects

@SpreadsheetDialect
@SpreadsheetDialectSpec
@FunctionSpec
@ParameterSpec

@Excel
@GoogleSheets
@Numbers

@spreadsheetLanguage

### Pointing

@pointing
@pointCue

@clickCell
@commitFormula
@commitFormulaWith
@cancelFormula
@moveReference
@CommitStep
@PointerMove
@Pointer
@PointerTarget
@CellPosition
@ReferenceEnd
@AxisPosition

### Keymaps

@excelKeymap
@googleSheetsKeymap
@numbersKeymap
@entryHistoryKeymap

### Commands

@movePointer
@GridStep
@movePointerToSheet
@movePointerHome
@pointWholeColumns
@pointWholeRows
@commitFormulaOnArrow
@cycleAbsolute
@cycleAbsoluteAndSelect
@toggleFormulaMode
@toggleFormulaModeAndPoint
@insertNewlineInEntry
@cursorFormulaStart
@leaveFirstParameter
@ignoreWhilePointing
@ignoreWhileEditing
@selectFirstCompletion
@selectLastCompletion
@selectPreviousCompletion
@dropDanglingPrefix
@finishReference
@openPickList
@toggleSignatureHelp

### State

@formulaMode
@FormulaMode
@setFormulaModeEffect
@SettableMode
@needsFormulaRefresh
@currentPointer
@pointerSheet
@closedFormula

### References

@referenceHighlighting
@formulaReferences
@FormulaReference
@referenceColor

@parseReference
@ParsedReference
@CellRange

### Split view

@mirrorFormula
@sharedHistory

### Completion and linting

@ifOperand
@spreadsheetLinter
@lintFormula
@FormulaProblem
@dialectLacks

### Translation

@translateFormula
@translateName

### Brackets

@renderBracketMatch
