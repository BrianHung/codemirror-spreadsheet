# Formula corpus

The distinct formulas of two sets of real spreadsheets, one per line, sorted, without the leading `=`:

- `enron.txt.gz`: 185,694 formulas from the spreadsheets attached to the Enron email release.
- `euses.txt.gz`: 52,957 formulas from the EUSES spreadsheet corpus.

Both are the sets Aivaloglou, Hoepelman and Hermans evaluated their grammar on, taken from the test data of [XLParser](https://github.com/spreadsheetlab/XLParser/tree/master/src/XLParser.Tests/data), with repeated formulas removed.

`malformed.txt` lists the formulas in them that are not valid, which the parser must reject.
