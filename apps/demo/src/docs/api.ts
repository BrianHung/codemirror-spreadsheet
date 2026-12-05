export const hostItems = [
  ["`functions`", "`name`, and optionally `description`, `helpUrl`, `parameters`, `boost`, `userDefined`."],
  ["`parameters`", "`name`, and optionally `description`, `optional`, `repeating`, `values`."],
  [
    "`names`",
    "A string, or `name` with an optional `refersTo`, `detail` and `description`. With `refersTo`, the name's cells are among the references.",
  ],
  ["`tables`", "`name`, `columns` as a list of strings, and optionally `description`."],
];

const presetKeymap = "`keymap`: `excelKeymap`, `googleSheetsKeymap`";

export const presets = [
  ["`A2:A`", "A cell and a name.", "A range to the end of the sheet.", "`dialect.openRanges`"],
  [
    "`A1:B2 B1:C3`, `(A1,B2)`, `@A1`, `A1#`, `A1.:.B9`",
    "Intersection, union, one cell of a range, spilled range, trimmed range.",
    "Errors.",
    "`dialect.referenceOperators`",
  ],
  ["`[Book.xlsx]Sheet1!A1`", "Another workbook.", "An error.", "`dialect.externalReferences`"],
  ["`[@Sales]`, and `[y]` in LAMBDA", "The formula's own table, and an optional parameter.", "Errors.", "`dialect.tableShorthand`"],
  ["`{A1:A3; B1:B3}`", "An error: an array holds constants.", "An array of any formulas.", "`dialect.arrayExpressions`"],
  ["`=SUM(1; 2)`", "An error, unless `;` is the locale's separator.", "Two arguments.", "`dialect.semicolonArguments`"],
  ["`=a≠b`", "A name.", "An error: names hold letters, not symbols.", "`dialect.symbolNames`"],
  ["`=1%%`", "A percentage of a percentage.", "An error.", "`dialect.repeatedPercent`"],
  ["`=ZZZ2000000`", "A name: a sheet ends at `XFD1048576`.", "A cell.", "`dialect.maxRows`, `dialect.maxColumns`"],
  [
    "`days` typed",
    "Lists DAYS, then NETWORKDAYS, by the alphabet.",
    "Lists what starts with it, shorter names first.",
    "`completionMatch`, `completionOrder`",
  ],
  ["Enter with the list open", "Commits what is typed. Tab takes the name.", "Takes the name.", "`acceptOnEnter`"],
  ["Error names", "`#SPILL!`, `#CALC!` and the other Excel errors.", "`#ERROR!` and the errors common to both.", "`dialect.errors`"],
  ["Escape on the argument hint", "Closes the hint. Again to cancel.", "Cancels the entry.", "`escapeClosesArgumentHint`"],
  ["An arrow key in a formula, where no reference can go", "Commits the entry, until it points.", "Moves the caret.", "`commitOnArrow`"],
  ["F2 on a reference", "Switches between enter and edit mode.", "Points at the reference: arrows move it.", "`repointOnToggle`"],
  [
    "An arrow after `A1:` or a space, and F4 on `A1:B2`",
    "Points. F4 cycles the cell at the caret.",
    "Does not point. F4 cycles each end.",
    "`dialect.referenceOperators`",
  ],
  ["Moving the pointer after F4", "Moves to a relative reference.", "Keeps the `$` signs.", "`keepAbsolute`"],
  ["Typing `+` in edit mode, or a click after `(`", "Stays in edit mode.", "Arrows point again.", "`pointAfterEdit`"],
  [
    "Home, Ctrl+Home, Ctrl+Space, Shift+Space while pointing",
    "First column, first cell, whole column, whole row.",
    "Nothing.",
    presetKeymap,
  ],
  ["Ctrl+Enter", "Commits, to fill the selection.", "Breaks the line.", presetKeymap],
  [
    "Next and previous sheet",
    "Ctrl+PageDown and Ctrl+PageUp, with Alt too, or Option+Arrow right and left on a Mac.",
    "Alt+ArrowDown and Alt+ArrowUp.",
    presetKeymap,
  ],
];

export const completion = [
  ["`=SU`", "Functions, with their parameters. Accepting inserts `SUM(`.", "`functions`"],
  ["`=Tax`", "Named ranges.", "`names`"],
  ["`=She`, `='My`", "Sheet names, quoted where needed, followed by `!`.", "`sheets`"],
  ["`=Sheet1!T`", "Named ranges only.", "`names`"],
  ["`=Ord`", "Table names.", "`tables`"],
  ["`=Orders[`, `=[@`", "The table's columns. After `Orders[`, also `#All`, `#Headers` and its other parts.", "`tables`, `table`"],
  ["`=TR`", "Booleans.", "`dialect`"],
  ["`=#`", "Error values such as `#N/A`.", "`dialect`"],
];

export const pointAtOptions = [
  ["`extend`", "Stretch the current reference to the cell: Shift+click, or the far corner of a drag."],
  ["`add`", "Keep the current reference and write another after a separator."],
  ["`span`", '`"columns"` or `"rows"` for a click on a header: `B:B`, `2:2`.'],
  ["`sheet`", "The sheet the grid shows, when it is not the formula's own: `Prices!A1`."],
  ["`sheetTo`", "Run the reference through every sheet up to this one, for Shift+click on a sheet tab: `Sheet1:Sheet3!A1`."],
];

export const modes = [
  ["`ready`", "Nothing is being edited.", "Go to the host's `navigate`, which moves to another cell."],
  ["`enter`", "A new entry is being typed.", "Start a reference where one fits. Otherwise commit."],
  ["`point`", "A reference is being chosen.", "Move the reference."],
  ["`edit`", "The text is being changed, after F2 or a click in it.", "Move the caret."],
];

export const keys = [
  ["Arrow", "Move the reference. Shift extends it to a range."],
  ["Ctrl or Cmd+Arrow", "Move to the edge of the grid. With `move`, the host can stop at the edge of the data."],
  ["Home, Ctrl+Home", "Point at the first column, or the first cell."],
  [
    "Ctrl+Space, Shift+Space",
    "Point at the whole column or row. Where a reference can go, Ctrl+Space points rather than opening the completion list.",
  ],
  ["Ctrl+PageDown, Ctrl+PageUp", "Point at the next or previous sheet. Also with Alt, and Alt+ArrowDown and Alt+ArrowUp."],
  ["Ctrl+Shift+PageDown, Ctrl+Shift+PageUp", "Extend across sheets: `Sheet1:Sheet3!A1`."],
  [
    "F4, Cmd+T on a Mac",
    "Cycle the `$` signs of the reference, or of every reference in the selection, through `$A$1`, `A$1`, `$A1` and `A1`, all to the state after the first one's.",
  ],
  ["F2, Ctrl+E", "Switch between enter and edit."],
  ["Shift+F1", "Hide the argument hint, or show it again. Bound by `argumentHints`, whatever the keymap."],
  ["Ctrl+Enter, Ctrl+Shift+Enter", "Commit without moving. `commit` is told to fill the selection, or to enter an array formula."],
  [
    "Enter, Tab",
    "Commit, and move down or right. With Shift, move up or left. After Tab, a spreadsheet takes Enter to the column the entries started in: `commit` is told which key it was. With the completion list open, accept the completion; see `acceptOnEnter`.",
  ],
  ["Alt+Enter", "Break the line."],
  ["Escape", "Close the completion list if it is open. Otherwise cancel."],
];

export const classes = [
  ["`.cm-spreadsheet-reference`", "A reference. Its color is in `--cm-spreadsheet-reference`."],
  ["`.cm-spreadsheet-reference-active`", "The reference at the caret."],
  ["`.cm-spreadsheet-point-cue`", "The mark where a reference can start."],
  [
    "`.cm-spreadsheet-hint`",
    'The argument hint. Inside it: `-signature`, `-item`, `-param`, `-active`, `-description` and `-help`. With `position: "below"` it also has `-below`.',
  ],
  [
    "`--cm-spreadsheet-number`, `-string`, `-boolean`, `-error`, `-function`, `-table`, `-punctuation`",
    "The syntax colors. Set them in your theme to change one.",
  ],
  ["`[data-formula-mode]`", "The content element, with the mode as its value."],
];

export const spreadsheetOptions = [
  ["`functions`", "none", "Functions to complete and show hints for. A fixed list, because the parser is built from it."],
  [
    "`sheets`, `names`, `tables`",
    "none",
    "Sheet names, named ranges and tables to complete. A list, or a function of the state that returns one.",
  ],
  ["`table`", "none", "The table the formula's cell is in, so that `[@Sales]` completes its columns."],
  [
    "`formula`",
    '`"auto"`',
    'Which text is a formula. `"auto"`: text that starts with `=`, `+`, `-`, `@` or `{=`. `"always"`: all text. Or a function.',
  ],
  [
    "`origin`",
    "A1",
    "The cell the formula is in, counted from zero, or a function of the state. Pointing starts from it, and relative R1C1 references are relative to it.",
  ],
  [
    "`sheet`",
    "none",
    "The sheet the formula is in, or a function of the state. A reference without a prefix is on it, and one to another sheet gets a prefix.",
  ],
  ["`referenceStyle`", '`"A1"`', 'How cells are written: `"A1"` or `"R1C1"`.'],
  ["`dialect`", "`defaultDialect`", "Any part of a dialect: separators, booleans, error names, and whether `A2:A` is an open range."],
  ["`acceptOnEnter`", "`true`", "Whether Enter accepts the selected completion. With `false` only Tab does and Enter commits."],
  [
    "`commitOnArrow`",
    '`"unpointed"`',
    'Which entries an arrow key commits where no reference can go. `"unpointed"`: any entry until it points. `"text"`: only text, leaving a formula to the caret.',
  ],
  ["`repointOnToggle`", "`false`", "Whether F2 points at the reference under the caret."],
  ["`keepAbsolute`", "`true`", "Whether moving the pointer keeps its `$` signs."],
  ["`pointAfterEdit`", "`false`", "Whether edit mode ends where a reference can go, so the arrow keys point again."],
  ["`keymap`", "`pointingKeymap`", "The keys of pointing: any list of key bindings."],
  [
    "`completionMatch`",
    '`"prefix"`',
    'Which names a typed word lists: those that start with it, or with `"substring"` also those that contain it.',
  ],
  ["`completionOrder`", '`"shortest"`', 'Among equal matches, shorter function names first, or `"alphabetical"`.'],
  ["`pointing`", "off", "Modes and pointing: `true`, or the options of `pointing` below."],
  [
    "`referenceColors`",
    "seven colors",
    "The reference palette, or `false` to leave the text uncolored. `getReferences` lists the references either way.",
  ],
  ["`argumentHints`", "`true`", "`false` for no tooltip, or `render(hint, state)`, which returns the tooltip's element, or null for none."],
  ["`argumentHintPosition`", '`"above"`', 'Where the argument hint shows: `"above"` or `"below"`.'],
  ["`escapeClosesArgumentHint`", "`false`", "Whether Escape closes the argument hint before it cancels the entry."],
  [
    "`autocomplete`",
    "`true`",
    "Options for CodeMirror's `autocompletion()`, such as `icons` or `optionClass`, or `false` to supply your own. `spreadsheetCompletionSource` is the source, to wrap or combine with yours.",
  ],
  ["`highlight`, `bracketMatching`", "`true`", "Set to `false` to supply your own."],
];

export const pointingOptions = [
  ["`mode`", '`"enter"`', 'The starting mode: `"ready"`, `"enter"` or `"edit"`. Use `"ready"` for a formula bar that is always on screen.'],
  [
    "`rows`, `columns`",
    "The dialect's",
    "The size of a sheet, or a function of the state and the sheet pointed at. That is the formula's own `sheet` when the reference has no prefix, and null without one.",
  ],
  [
    "`commit`, `cancel`",
    "none",
    "Called on Enter, Tab and Escape. `commit` is given the view and where to go next, as `{ rows, columns }`, with `key` for Enter, Tab or Home, `fill` for Ctrl+Enter and `array` for Ctrl+Shift+Enter. Return true to go to ready. Without them the keys are not bound.",
  ],
  [
    "`navigate`",
    "none",
    "Called in ready mode for Enter, Tab and the arrow keys, with the same direction as `commit`, plus `extend` for Shift and `jump` for Ctrl or Cmd.",
  ],
  ["`move`", "one cell", "Where an arrow key takes the pointer: over hidden rows or merged cells, or to the edge of the data."],
  ["`formatReference`", "`A1`", "The text written for a pointed reference."],
  [
    "`transitions`",
    "none",
    'Changes to the mode table, `formulaTransitions`: `{ enter: { caret: "enter" } }` keeps entering after a click in the text.',
  ],
  ["`cue`", "`true`", "`false` hides the mark where a reference can start."],
];

export const state = [
  [
    "`getReferences(state)`",
    'Each reference, in the order written: `text`, `from`, `to`, `kind` (`"cell"`, `"range"`, `"columns"`, `"rows"`, `"spill"`, `"name"` or `"structured"`), `color`, `colorIndex`, `sheet` (the formula\'s own without a prefix), `sheetTo`, `file`, a `key` equal for references to the same cells, and `range`: `{ startRow, startColumn, endRow, endColumn }` from zero, `Infinity` at an open end, null for a table column or a name without `refersTo`.',
  ],
  ["`getActiveReference(state)`", "The reference at the caret, or null."],
  [
    "`getPointer(state)`",
    "The reference being pointed at, with its `anchor`, `head`, and `sheet` and `range` as in `getReferences`, or null.",
  ],
  ["`getFormulaMode(state)`", '`"ready"`, `"enter"`, `"point"` or `"edit"`. Null without `pointing`.'],
  [
    "`getArgumentHint(state)`",
    "The call the caret is in, or null: its `name`, the function's `spec` or null, the index of the `argument`, the `parameters` it can be (two while an open call could still repeat a group), and the positions `from` of the name and `open` of the bracket.",
  ],
  ["`isFormula(state)`", "Whether the text is a formula."],
];

export const commands = [
  ["`pointAt(view, cell, options)`", "Point at a cell, for a click or drag on the grid."],
  ["`pointBy(rows, columns, options)`", "Move the pointed reference. Options: `extend` stretches it, `jump` goes to the edge."],
  ["`pointSheet(direction, options)`", "Point at the next sheet with `1`, the previous with `-1`. With `extend`, run through sheets."],
  ["`pointHome({ toFirstCell?, extend? })`", "Point at the first column, or the first cell."],
  ['`pointWhole("columns" | "rows")`', "Point at the whole column or row."],
  ["`cycleAbsolute`", "Cycle the `$` signs of the reference at the caret, or of every reference in the selection."],
  ["`insertLineBreak`", "Break the line, where Enter would commit."],
  ["`toggleFormulaMode`", "Switch between enter and edit."],
  ["`commitFormula(direction)`, `cancelFormula`", "Call the host's `commit` or `cancel`, and close the completion list."],
  ["`closeArgumentHint`", "Hide the argument hint until the caret is in another call. Bound to Escape."],
  ["`toggleArgumentHint`", "Hide the argument hint, or show it again. Bound to Shift+F1."],
  ["`canPoint(state)`", "Whether a click on the grid would write a reference."],
];

export const transitions = [
  ["`type`", "The user changed part of the text.", "enter", "enter", "enter", "edit"],
  ["`pointKey`", "An arrow key wrote or moved a reference.", "ready", "point", "point", "edit"],
  ["`pointMouse`", "`pointAt` wrote or moved a reference.", "ready", "point", "point", "point"],
  ["`caret`", "The user moved the caret into the text.", "edit", "edit", "edit", "edit"],
  ["`caretToOperand`", "The user moved the caret to where a reference fits.", "edit", "enter", "edit", "edit"],
  ["`toggle`", "F2.", "edit", "edit", "edit", "enter"],
  ["`commit`", "The host accepted Enter or Tab.", "ready", "ready", "ready", "ready"],
  ["`cancel`", "The host accepted Escape.", "ready", "ready", "ready", "ready"],
  [
    "`hostEdit`",
    "The host changed the text: another cell, undo, a collaborator. While pointing, only a change to the pointed reference counts.",
    "ready",
    "enter",
    "enter",
    "edit",
  ],
];

export const helpers = [
  ["`functionsFromNames(names, docs)`", "A function list from the names an engine reports, with details from `docs` where a name matches."],
  [
    "`localizeDialect(dialect, translations)`",
    'The dialect under local names, as in `{ SUM: "SOMA" }`. `spreadsheet()` shows the function list under them too.',
  ],
  [
    "`translateFormula(text, from, to)`",
    "The formula from one dialect's separators and names to another's. Text that does not start like a formula stays as it is; for a formula stored without `=`, give `from` `formula: \"always\"`.",
  ],
  ["`formatSignature(function, separator)`", "A function of the list as text, for your own hint or help page: `SUM(...number)`."],
  [
    "`parseReference(text, notation)`",
    'The `kind`, `sheet`, `file` and `range` of reference text such as `Sheet1!$A$1:B2`, or null. `notation` is optional: `{ style: "R1C1", origin }` reads R1C1 text relative to a cell.',
  ],
  [
    "`closedFormula(state)`",
    "The text with open brackets and an open string closed, as a spreadsheet does on Enter: `=SUM(A1` is `=SUM(A1)`. Use it in `commit`.",
  ],
  ["`mirrorFormula(other)`", "Copy each edit, caret move and mode change to another view: the formula bar and the in-cell editor."],
  [
    "`sharedHistory(owner, commands?)`",
    "Undo and redo in another view's history, from the keys and the browser's menu. Pass `{ undo, redo }` for another history, such as Yjs's.",
  ],
  [
    "`moveReference(state, reference, range)`",
    "The change that makes a reference cover other cells, for a grid where the user drags a reference's outline. Dispatch it. Null for a name or a table column, for a range off the sheet, and where one of the range and the reference is open at an end and the other is not.",
  ],
];

export const dialects = [
  ["`defaultDialect`", "What Excel and Google Sheets both write."],
  ["`excelDialect`", "What Excel writes, as in Excel and Google Sheets above."],
  ["`googleSheetsDialect`", "What Google Sheets writes."],
  ["`commaDecimalDialect`", "The separators of a comma-decimal locale. Spread it over another dialect: `=SUM(1,5; 2)` and `{1\\2; 3\\4}`."],
];

export const syntax = [
  ["Cells, ranges, whole columns and rows", "`$A$1`, `A1:B2`, `A:C`, `1:3`"],
  ["Sheets, ranges of sheets and other workbooks", "`'My Sheet'!A1`, `Sheet1:Sheet3!A1`, `[Book.xlsx]Sheet1!A1`"],
  ["Intersection and union", "`A1:C3 B:B`, `(A1,B2)`"],
  ["Names and tables", "`TaxRate`, `Orders[Sales]`, `[@Units]`"],
  ["Arrays", "`{1,2;3,4}`, `{=SUM(A1:A3*10)}`"],
  ["Dynamic arrays and lambdas", "`A1#`, `@A1:A9`, `LAMBDA(x, x+1)(2)`"],
  ["Data types", '`A2.Price`, `A2.[Start date]`, `A2.GetFields("Team")`'],
  ["Trim ranges", "`A1.:.B5`"],
  ["Google Sheets", "`A2:A`, `{A1:A3; B1:B3}`"],
  ["R1C1", '`R[1]C[-1]`, with `referenceStyle: "R1C1"`'],
];
