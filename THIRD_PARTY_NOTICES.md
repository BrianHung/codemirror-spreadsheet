# Third-Party Notices

The published packages contain no third-party code or data.

## Grammar

The grammar follows Aivaloglou, Hoepelman and Hermans, [*A grammar for spreadsheet formulas evaluated on two large datasets*](https://doi.org/10.1109/SCAM.2015.7335408) (SCAM 2015).

## Test corpus

`packages/lezer-spreadsheet/test/corpus` holds the distinct formulas of the Enron and EUSES spreadsheet corpora, taken from the test data of [XLParser](https://github.com/spreadsheetlab/XLParser). It is used by the tests only and is not published to npm. The corpora are research datasets: XLParser's licence and the corpora's own terms apply to the formulas.

## Demo site

The site computes values with [HyperFormula](https://github.com/handsontable/hyperformula), used under GPLv3, which the published packages do not depend on, and [IronCalc](https://github.com/ironcalc/IronCalc), licensed under MIT or Apache 2.0. Its grid is [Glide Data Grid](https://github.com/glideapps/glide-data-grid), licensed under MIT.
