import ist from "ist"
import {columnLetters, formatEnd, parseEnd} from "../dist/index.js"

// JSON writes Infinity as null, which would let a missing bound pass.
const json = value => JSON.stringify(value, (_, v) => v == Infinity ? "Infinity" : v)
function istJSON(a, b) { ist(json(a), json(b)) }

describe("cells", () => {
  it("round-trips cells", () => {
    let last = {row: {index: 1048575, absolute: true}, column: {index: 16383, absolute: false}}
    ist(formatEnd(last), "XFD$1048576")
    istJSON(parseEnd("XFD$1048576"), last)
    ist(parseEnd("XFE1"), null)
    ist(parseEnd("A1048577"), null)
    let wide = {maxRows: 1e9, maxColumns: 1e6}, corner = {row: {index: 999999999, absolute: false}, column: {index: 999999, absolute: false}}
    ist(formatEnd(corner, wide), "BDWGN1000000000")
    istJSON(parseEnd("BDWGN1000000000", wide), corner)
    ist(parseEnd("BDWGO1", wide), null)
    let r1c1 = {referenceStyle: "R1C1", origin: {row: 4, column: 2}}
    ist(parseEnd("R0C1", r1c1), null)
    istJSON(parseEnd("R1C1", r1c1), {row: {index: 0, absolute: true}, column: {index: 0, absolute: true}})
    let relative = parseEnd("R[-1]C", r1c1)
    istJSON(relative, {row: {index: 3, absolute: false}, column: {index: 2, absolute: false}})
    ist(formatEnd(relative, r1c1), "R[-1]C")
    istJSON(parseEnd("$B"), {row: null, column: {index: 1, absolute: true}})
    istJSON(parseEnd("R2", r1c1), {row: {index: 1, absolute: true}, column: null})
    for (let index of [1.5, -1, Infinity]) {
      ist.throws(() => columnLetters(index), /Invalid index/)
      ist.throws(() => formatEnd({row: null, column: {index, absolute: false}}, r1c1), /Invalid index/)
    }
  })
})
