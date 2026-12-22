import { parser } from "lezer-spreadsheet";

parser.parse("=SUM(A1:B2)").toString();
// CellContent("=",FunctionCall(Function,ArgList("(",RangeReference(Cell,":",Cell),")")))
