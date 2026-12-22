# Third-party notices

The three npm packages are MIT-licensed. Their archives exclude the demo, workbook datasets and test fixtures. Imported packages retain their own licenses.

## Grammar and tests

The grammar follows Aivaloglou, Hoepelman and Hermans, [*A grammar for spreadsheet formulas evaluated on two large datasets*](https://doi.org/10.1109/SCAM.2015.7335408) (SCAM 2015).

The [corpus check](packages/lezer-spreadsheet/test/corpus/README.md) uses deduplicated Enron and EUSES formula lists from [XLParser](https://github.com/spreadsheetlab/XLParser/tree/master/src/XLParser.Tests/data). XLParser lists [MPL 2.0](https://github.com/spreadsheetlab/XLParser/blob/master/LICENSE.md). This repository grants no rights to the underlying workbooks. The formula lists are separate from the MIT-licensed code.

## Demo

- [HyperFormula](https://github.com/handsontable/hyperformula) runs only in local development under [GPL version 3](apps/demo/public/GPL-3.0.txt). Production pages show integration code. The site build rejects imports of the engine and its language packs.
- [IronCalc](https://github.com/ironcalc/IronCalc) provides the WebAssembly engine and the function names in `ironcalc-names.json`. The demo uses the MIT option. The build includes IronCalc's copyright, license and third-party notices.
- [Glide Data Grid](https://github.com/glideapps/glide-data-grid) provides the grid under the MIT license.

The site build writes the installed dependency notices to `out/licenses.txt`. Keep that file with the static export. Run `pnpm dev` locally to try the HyperFormula grid. Do not distribute the development build.
